import { z } from "zod";

import { MAX_POSTING_JSON_METADATA_BYTES, type ProfileUpdateOperation } from "@/lib/hive-operations";
import { SHA256_HEX, sha256Hex } from "@/lib/sha256";

import { ABOUT_MAX_LENGTH, DISPLAY_NAME_MAX_LENGTH, LOCATION_MAX_LENGTH, profileOf, profileWebsite, WEBSITE_MAX_LENGTH } from "./user";

/**
 * Editing one's own profile (display name, about, location, website, profile and cover image):
 * the form's rules, the merge into the account's current `posting_json_metadata`, and the ONE
 * builder of the `account_update2` that writes it. Pure, shared by the browser (the form, the
 * wallet route) and the server signer (signing.ts), so both send byte-identical operations.
 *
 * Other apps keep their own keys in `posting_json_metadata` (token lists, settings, keys of other
 * protocols), so an update starts from the current value read from the chain right before it is
 * built and changes only the edited profile fields; every other key, inside `profile` or beside
 * it, is kept. A current value that is not a JSON object is never overwritten silently: the user
 * has to confirm a reset (`reset: true`).
 */

/** Longest image URL accepted (the image hoster's URLs are about 100 characters). */
export const PROFILE_IMAGE_URL_MAX_LENGTH = 1_000;

/** The profile version this app writes (`profile.version`), the current one across Hive front-ends. */
export const PROFILE_VERSION = 2;

/** The editable fields, as the form holds them. An empty string removes the field. */
export interface ProfileFields {
  name: string;
  about: string;
  location: string;
  website: string;
  profileImage: string;
  coverImage: string;
}

export const EMPTY_PROFILE_FIELDS: ProfileFields = { name: "", about: "", location: "", website: "", profileImage: "", coverImage: "" };

/** Which `profile` key each field writes. */
const PROFILE_KEYS = {
  name: "name",
  about: "about",
  location: "location",
  website: "website",
  profileImage: "profile_image",
  coverImage: "cover_image",
} as const satisfies Record<keyof ProfileFields, string>;

const length = (text: string) => Array.from(text).length;
const noControl = (text: string) => !/[\p{Cc}]/u.test(text.replace(/\n/g, ""));
const oneLineNoControl = (text: string) => !/[\p{Cc}]/u.test(text);

/**
 * An image address: http or https (images are always shown through the image proxy, and older
 * profiles have http links that must stay savable), a host with a dot, no credentials, at most
 * PROFILE_IMAGE_URL_MAX_LENGTH.
 */
export function isProfileImageUrl(value: string): boolean {
  if (value.length > PROFILE_IMAGE_URL_MAX_LENGTH || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Why a field is not accepted, for the form's messages. */
export type ProfileFieldProblem = "too-long" | "invalid";
export type ProfileFieldProblems = Partial<Record<keyof ProfileFields, ProfileFieldProblem>>;

const MAX_LENGTHS: Record<keyof ProfileFields, number> = {
  name: DISPLAY_NAME_MAX_LENGTH,
  about: ABOUT_MAX_LENGTH,
  location: LOCATION_MAX_LENGTH,
  website: WEBSITE_MAX_LENGTH,
  profileImage: PROFILE_IMAGE_URL_MAX_LENGTH,
  coverImage: PROFILE_IMAGE_URL_MAX_LENGTH,
};

/** The longest each field may be, for the form's counters and `maxLength`. */
export const profileFieldMaxLength = (field: keyof ProfileFields) => MAX_LENGTHS[field];

/** The fields as they are written: trimmed (about keeps its inner line breaks). */
export function normaliseProfileFields(fields: ProfileFields): ProfileFields {
  return {
    name: fields.name.trim(),
    about: fields.about.replace(/\r\n?/g, "\n").trim(),
    location: fields.location.trim(),
    website: fields.website.trim(),
    profileImage: fields.profileImage.trim(),
    coverImage: fields.coverImage.trim(),
  };
}

/** The form's checks, on normalised fields: lengths, no control characters, a web link, image links. */
export function profileFieldProblems(raw: ProfileFields): ProfileFieldProblems {
  const fields = normaliseProfileFields(raw);
  const problems: ProfileFieldProblems = {};
  for (const key of Object.keys(PROFILE_KEYS) as (keyof ProfileFields)[]) {
    if (length(fields[key]) > MAX_LENGTHS[key]) problems[key] = "too-long";
  }
  if (!problems.name && !oneLineNoControl(fields.name)) problems.name = "invalid";
  if (!problems.location && !oneLineNoControl(fields.location)) problems.location = "invalid";
  if (!problems.about && !noControl(fields.about)) problems.about = "invalid";
  if (!problems.website && fields.website !== "" && profileWebsite(fields.website) === null) problems.website = "invalid";
  for (const key of ["profileImage", "coverImage"] as const) {
    if (!problems[key] && fields[key] !== "" && !isProfileImageUrl(fields[key])) problems[key] = "invalid";
  }
  return problems;
}

/** The form's starting values: the profile as the chain has it (posting metadata first, then the older json_metadata). */
export function profileFieldsOf(postingJson: string | null, json: string | null): ProfileFields {
  const posting = profileOf(postingJson);
  const legacy = profileOf(json);
  const pick = (key: (typeof PROFILE_KEYS)[keyof ProfileFields]) => posting[key]?.trim() || legacy[key]?.trim() || "";
  return {
    name: pick("name"),
    about: pick("about"),
    location: pick("location"),
    website: pick("website"),
    profileImage: pick("profile_image"),
    coverImage: pick("cover_image"),
  };
}

type JsonObject = Record<string, unknown>;
const isJsonObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

/** The current `posting_json_metadata` as an object: empty is `{}`; anything else that is not a JSON object is null. */
export function parsePostingMetadata(text: string): JsonObject | null {
  if (text.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

/**
 * The new `posting_json_metadata`: `base` (the current value) with the edited profile fields set
 * (an empty field removed) and `profile.version` 2; every other key kept as it was. With `reset`,
 * a base that is not a JSON object is replaced by `{}` first. Null when the base is not a JSON
 * object and `reset` is false, or the result is over MAX_POSTING_JSON_METADATA_BYTES.
 */
export function mergeProfileMetadata(base: string, raw: ProfileFields, reset: boolean): string | null {
  const parsed = parsePostingMetadata(base) ?? (reset ? {} : null);
  if (parsed === null) return null;
  const fields = normaliseProfileFields(raw);
  const profile: JsonObject = isJsonObject(parsed.profile) ? { ...parsed.profile } : {};
  for (const [field, key] of Object.entries(PROFILE_KEYS) as [keyof ProfileFields, string][]) {
    if (fields[field] === "") delete profile[key];
    else profile[key] = fields[field];
  }
  profile.version = PROFILE_VERSION;
  const merged = JSON.stringify({ ...parsed, profile });
  return utf8Bytes(merged) <= MAX_POSTING_JSON_METADATA_BYTES ? merged : null;
}

const fieldsSchema = z.object({
  name: z.string(),
  about: z.string(),
  location: z.string(),
  website: z.string(),
  profileImage: z.string(),
  coverImage: z.string(),
});

/**
 * The `updateProfile` action's input: the edited fields, the account's current
 * `posting_json_metadata` as read from the chain right before sending (`base`), and whether the
 * user confirmed replacing a base that is not a JSON object. Valid only when every field passes
 * its checks and the merge succeeds within the size cap.
 */
export const profileUpdateInputSchema = z
  .object({
    fields: fieldsSchema,
    base: z.string().refine((text) => utf8Bytes(text) <= MAX_POSTING_JSON_METADATA_BYTES),
    reset: z.boolean(),
  })
  .refine(({ fields }) => Object.keys(profileFieldProblems(fields)).length === 0)
  .refine(({ fields, base, reset }) => mergeProfileMetadata(base, fields, reset) !== null);
export type ProfileUpdateInput = z.infer<typeof profileUpdateInputSchema>;

/** The ONE builder of the profile update: only `posting_json_metadata` changes. Call with a valid input. */
export function profileUpdateOperation(account: string, { fields, base, reset }: ProfileUpdateInput): ProfileUpdateOperation {
  const merged = mergeProfileMetadata(base, fields, reset);
  if (merged === null) throw new Error("profileUpdateOperation: input not valid");
  return ["account_update2", { account, json_metadata: "", posting_json_metadata: merged, extensions: [] }];
}

/** What the edit form starts from: the fields, the current metadata, and whether it is a JSON object. */
export interface EditableProfile {
  account: string;
  fields: ProfileFields;
  /** The current `posting_json_metadata`, exactly as the chain has it. */
  base: string;
  /** False when `base` is not a JSON object: saving needs the user's confirmation to reset it. */
  baseValid: boolean;
}

/** SHA-256 of the written metadata (hex), to recognise the update once Hive's database has it. Browser and server. */
export const profileMetadataDigest = (metadata: string): Promise<string> => sha256Hex(metadata);

export const profileDigestSchema = z.string().regex(SHA256_HEX);

import { z } from "zod";

import { routes } from "@/config/routes";
import type { Amount } from "@/domain/wallet/wallet";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { avatarUrl, proxiedImageUrl } from "@/domain/media/media";
import type { Degradable } from "@/domain/source/source";

/**
 * Users: the DTOs components receive, and the pure rules about accounts both sides need (profile
 * metadata, reputation, the website link). No I/O; the DAL is `user.data.ts`.
 */

/** What is known from the account name alone: the reference cards, comments and snaps carry. */
export interface UserRef {
  /** Hive account name. */
  name: string;
  /** Proxied profile picture; may 404 for unknown accounts (Avatar falls back to initials). */
  avatarUrl: string;
  profileUrl: string;
}

/** The ONE place an account name becomes a UserRef. */
export function toUserRef(name: string): UserRef {
  return { name, avatarUrl: avatarUrl(name), profileUrl: routes.user(name) };
}

/** An ISO time with seconds and optional milliseconds, in UTC: the key of "newest first" account lists. */
export const ISO_TIME_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * The keyset cursor of a list of accounts ordered by a key, then by account name (who voted, who
 * liked): "<key>~<account>". The one copy of its format and checks.
 */
export const encodeAccountKeyCursor = (key: string, account: string): string => `${key}~${account}`;

/** A cursor back to its parts; null unless the key matches `keyPattern` and the account is valid. */
export function decodeAccountKeyCursor(cursor: string, keyPattern: RegExp): { key: string; account: string } | null {
  const at = cursor.lastIndexOf("~");
  if (at <= 0) return null;
  const key = cursor.slice(0, at);
  const account = cursor.slice(at + 1);
  return keyPattern.test(key) && isAccountName(account) ? { key, account } : null;
}

/** A user with what their profile says: a row in a followers list. Built by the DAL mapper only. */
export interface User extends UserRef {
  /** The profile's display name, or the account name when it has none. */
  displayName: string;
  /** The usual Hive reputation score (25 for a new account), whole number. */
  reputation: number;
  /** The profile's one-paragraph "about", plain text; null when empty. */
  about: string | null;
}

/** A link the profile names as its website: only http(s), shown without the scheme. */
export interface ProfileWebsite {
  href: string;
  label: string;
}

/** Everything the profile header shows. Built by the one mapper in `user.data.ts`. */
export interface UserProfile extends User {
  /** Proxied cover image (the header's banner), or null. */
  coverUrl: string | null;
  location: string | null;
  website: ProfileWebsite | null;
  /** ISO 8601: when the account was created. */
  joinedAt: string;
  followers: number;
  following: number;
  /** hivemind's count of the account's posts and comments together (not deleted); null when unknown. */
  postCount: number | null;
  /** The account's OWN Hive Power (its VESTS, without delegations in or out); null when it could not be read. */
  ownHp: Amount | null;
}

// ---------------------------------------------------------------------------------------------
// Profile metadata (`posting_json_metadata`, older accounts `json_metadata`)

/** Longest display name, location and about kept (others front-ends cut them shorter still). */
export const DISPLAY_NAME_MAX_LENGTH = 40;
export const LOCATION_MAX_LENGTH = 60;
export const ABOUT_MAX_LENGTH = 300;
export const WEBSITE_MAX_LENGTH = 200;

const text = z
  .unknown()
  .transform((value) => (typeof value === "string" ? value : undefined))
  .optional();

const profileSchema = z
  .object({
    name: text,
    about: text,
    location: text,
    website: text,
    profile_image: text,
    cover_image: text,
  })
  .catch({});

/** The profile fields a metadata JSON string holds (strings only; anything else is left out). */
export type MetadataProfile = z.infer<typeof profileSchema>;

/** The `profile` object of a metadata JSON string, or {} when it has none or is not JSON. */
export function profileOf(json: string | null): MetadataProfile {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || !("profile" in parsed)) return {};
    return profileSchema.parse(parsed.profile);
  } catch {
    return {};
  }
}

/** A one-line text field: control characters and runs of spaces collapsed, cut to `max`; null when empty. */
function oneLine(value: string | undefined, max: number): string | null {
  const cleaned = (value ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  return cleaned === "" ? null : Array.from(cleaned).slice(0, max).join("");
}

/**
 * The website a profile names, if it is a plain http(s) link. A bare host ("example.com") gets
 * https. Anything else (javascript:, data:, a mailto) is dropped. The label is the link without
 * its scheme, "www." and a trailing slash.
 */
export function profileWebsite(value: string | undefined): ProfileWebsite | null {
  const raw = (value ?? "").trim();
  if (raw === "" || raw.length > WEBSITE_MAX_LENGTH || /\s/.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || url.username || url.password) {
    return null;
  }
  const label = `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}${url.search}`.replace(/\/$/, "");
  return { href: url.href, label };
}

/** What a profile shows from its metadata. `posting_json_metadata` wins; `json_metadata` is the older place. */
export interface ProfileMetadata {
  displayName: string | null;
  about: string | null;
  location: string | null;
  website: ProfileWebsite | null;
  coverUrl: string | null;
}

/**
 * The ONE place an account's metadata JSON becomes what the profile shows. The posting metadata
 * is read first (what current front-ends write); a field it lacks is taken from the older
 * `json_metadata`. Untrusted input: strings only, cut short, images only through the proxy.
 */
export function profileMetadata(postingJson: string | null, json: string | null): ProfileMetadata {
  const posting = profileOf(postingJson);
  const legacy = profileOf(json);
  const pick = (key: keyof z.infer<typeof profileSchema>) => posting[key]?.trim() || legacy[key]?.trim() || undefined;
  const cover = pick("cover_image");
  return {
    displayName: oneLine(pick("name"), DISPLAY_NAME_MAX_LENGTH),
    about: oneLine(pick("about"), ABOUT_MAX_LENGTH),
    location: oneLine(pick("location"), LOCATION_MAX_LENGTH),
    website: profileWebsite(pick("website")),
    coverUrl: cover ? proxiedImageUrl(cover) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Reputation

/**
 * The usual Hive reputation score from hivemind's raw reputation (`(log10(|raw|) − 9) × 9 + 25`,
 * negative for a negative raw value, 25 for zero), rounded down as Hive front-ends show it.
 * `raw` arrives as a string (bigint column). The one copy of this rule.
 */
export function reputationScore(raw: string | number | bigint): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value === 0) return 25;
  const level = Math.log10(Math.abs(value)) - 9;
  const score = (level < 0 ? 0 : level) * 9 * Math.sign(value) + 25;
  return Math.floor(score);
}

/**
 * The lowest raw reputation whose display score (`reputationScore`) is at least `score`: the inverse
 * of the rule above, for a floor written in SQL over the stored raw value. Score 25 gives -10⁹ (a
 * raw value down to −10⁹ still shows 25).
 */
export function minRawReputation(score: number): number {
  const level = 9 + Math.abs(score - 25) / 9;
  return score > 25 ? Math.ceil(10 ** level) : -Math.floor(10 ** level);
}

/**
 * The KE ratio ("Krampus coefficient", defined by @azircon and shown by PeakD after the reputation):
 * the author and curation rewards an account has earned in its lifetime divided by the Hive Power it
 * holds now, `(posting_rewards + curation_rewards) / own HP`. Low means the account keeps (powers up)
 * what it earns; high means it earned far more than it holds. The one copy of this rule.
 * - Inputs in milli-HIVE: `condenser_api.get_accounts` `posting_rewards` and `curation_rewards` are
 *   thousandths of HIVE; own HP is the account's own `vesting_shares` through `vestsToHp`.
 * - Held HP is the account's OWN stake: HP delegated away still counts, HP delegated to it does not
 *   (the definition's "held HP"; a delegation lends voting power, not ownership).
 * - No HP (zero or below one milli-HIVE): null, the ratio is undefined; shown as nothing.
 * - A new account that earned nothing: 0.
 */
export function keRatio(rewards: { postingRewards: bigint; curationRewards: bigint }, ownHp: bigint): number | null {
  const zero = BigInt(0);
  if (ownHp <= zero) return null;
  const earned = rewards.postingRewards + rewards.curationRewards;
  return Number(earned > zero ? earned : zero) / Number(ownHp);
}

/** What the reputation badge's popover shows besides the score (`loadAuthorKe`): the KE ratio, null when undefined. */
export interface AuthorKe {
  ke: number | null;
}

/**
 * The raw reputation behind a display score (the inverse of `reputationScore`), for accounts read
 * from the bridge API, which reports only the score (two decimals). Rounded down to the same whole
 * score; a score within 0.01 of the next whole number may show one higher than HafSQL would.
 */
export function rawReputationOf(score: number): string {
  if (!Number.isFinite(score) || score === 25) return "0";
  const sign = Math.sign(score - 25);
  // Nudged toward a higher score, so a whole score (60.00) does not floor to the one below.
  const level = Math.abs(score - 25) / 9 + 9 + sign * 1e-9;
  return (sign * Math.round(10 ** level)).toFixed(0);
}

// ---------------------------------------------------------------------------------------------
// Lists (followers, following)

/** Accounts per followers / following page. */
export const USER_LIST_PAGE_SIZE = 30;

/** One page of a followers or following list. */
/** `degraded`: the Hive API fallback's first page (by name, no further pages). */
export interface UserListPage extends Degradable {
  users: User[];
  /** Opaque; pass back for the next page. Null at the end. */
  nextCursor: string | null;
}

/** Where a followers / following page stopped: the last row's follow block and account id (newest follows first). */
export interface UserListCursor {
  blockNum: number;
  id: number;
}

export const encodeUserListCursor = ({ blockNum, id }: UserListCursor): string => `${blockNum}.${id}`;

/** A list cursor from outside, or null (= the first page) when malformed. */
export function decodeUserListCursor(value: string | null | undefined): UserListCursor | null {
  const match = value ? /^(\d{1,10})\.(\d{1,10})$/.exec(value) : null;
  if (!match) return null;
  const [blockNum, id] = [Number(match[1]), Number(match[2])];
  return blockNum <= 2_147_483_647 && id <= 2_147_483_647 ? { blockNum, id } : null;
}

/** Longest list cursor accepted from the browser. */
export const USER_LIST_CURSOR_MAX_LENGTH = 21;

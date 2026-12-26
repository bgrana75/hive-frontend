import "server-only";

import { loadSigningKey, type HiveOperation, type SigningKey, type UnsignedTransaction } from "@/server/hive-crypto";
import type { HeadBlock } from "@/server/hive-rpc";
import { chainRuleOf, isDuplicateTransactionError, isMissingAuthorityError, isResourceCreditError, type ChainRule } from "@/lib/hive-errors";
import { MAX_POSTING_JSON_METADATA_BYTES } from "@/lib/hive-operations";
import { THREESPEAK_ASSET_PATTERN, THREESPEAK_BENEFICIARIES, threeSpeakEmbedUrl } from "@/config/threespeak";
import {
  CROSS_POST_MESSAGE_SEPARATOR,
  CROSS_POST_PAYOUT,
  CROSS_POST_TAG,
  crossPostLead,
  crossPostPermlink,
  MAX_CROSS_POST_MESSAGE_BYTES,
} from "@/config/cross-post";

/**
 * The server signer (docs/AUTH.md §4): the only code that holds the app account's posting key.
 * It signs and broadcasts transactions of allow-listed posting operations that the signing DAL
 * (src/domain/signing) built from validated input, for users who granted the app account posting
 * authority. Everything else is refused here a second time, by shape.
 *
 * The key lives only in this closure as an opaque SigningKey (src/server/hive-crypto); it is never
 * returned, logged or serialised, and errors never carry it, a signature or the transaction.
 */

/** Transactions expire this long after the head block: short, so a stuck one cannot land much later. */
export const TRANSACTION_EXPIRATION_MS = 60_000;
/** Most operations in one transaction (a like batch is at most 5; every other action is one). */
export const MAX_OPERATIONS_PER_TRANSACTION = 5;
/** Longest custom_json payload accepted (the chain's limit is 8 KiB). */
const MAX_CUSTOM_JSON_LENGTH = 8_192;
/** Longest comment body and json_metadata accepted, in UTF-8 bytes (a transaction is at most 64 KiB). */
const MAX_COMMENT_BODY_BYTES = 50_000;
const MAX_JSON_METADATA_BYTES = 8_192;
const MAX_TITLE_BYTES = 255;
/** Hive's identifier limits (account 16, permlink 256), checked by shape only: the chain checks the rest. */
const MAX_ACCOUNT_LENGTH = 16;
const MAX_PERMLINK_LENGTH = 256;
const FULL_WEIGHT = 10_000;
/** A root post's json_metadata: the keys this app writes (commentMetadata), and their list limits. */
const ROOT_METADATA_KEYS: ReadonlySet<string> = new Set(["app", "format", "tags", "users", "links", "image", "video"]);
const MAX_METADATA_LIST = 10;
const MAX_METADATA_TAG_LENGTH = 24;
const MAX_METADATA_ITEM_LENGTH = 1_000;
const MAX_APP_LENGTH = 100;

/**
 * The allow-list (the safety net behind the domain's builder registry, src/domain/signing): the
 * operation names and, for custom_json, the ids the server may sign, each with its exact shape.
 * Grows with each posting-level feature; never a catch-all: games and layer-2 apps accept
 * posting-key custom_json for things of value. `comment_options` is on it in ONE form only: the
 * mandatory 3Speak reward split, right after the `comment` it belongs to, for a post carrying the
 * 3Speak video block of an asset the caller confirms our server issued to that author
 * (`isThreeSpeakPublication`, owner approval 2026-12-24); and the declined payout of a cross-post,
 * right after the new root post that cross-posts an original the caller checked
 * (`isCrossPostPublication`); every other comment_options is refused.
 * A reblog of one's own post is refused, with one exception: the author's own reblog of the NEW
 * community post it follows in the same transaction (`withoutOwnReblog`, owner approval 2026-12-25).
 * Root posts are, with a stricter shape than replies (a
 * title, a plain category, and only the json_metadata keys this app writes). `claim_reward_balance`
 * is the one wallet operation on it: the account's own rewards into its own balances, with exact
 * asset texts and at least one non-zero amount. Nothing that moves money elsewhere (transfer,
 * power, delegation, savings) is ever on it. `account_update2` is on it only as a profile update:
 * the posting metadata and nothing else (no keys, no authorities, no `json_metadata`).
 */
export const SIGNABLE_CUSTOM_JSON_IDS: ReadonlySet<string> = new Set(["like", "follow", "community"]);
const SIGNABLE_OPERATIONS: ReadonlySet<string> = new Set(["custom_json", "vote", "comment", "delete_comment", "claim_reward_balance", "account_update2"]);

export type SignerStatus =
  | "ready"
  /** SERVER_SIGNING_ENABLED is not true: the kill switch is on. */
  | "switched-off"
  /** HIVEBRAPP_POSTING_KEY is not set. */
  | "not-configured"
  /** HIVEBRAPP_POSTING_KEY is not a valid private key. */
  | "invalid-key";

export type SignerErrorKind =
  | Exclude<SignerStatus, "ready">
  /** An operation outside the allow-list, or a malformed batch. Nothing was signed. */
  | "not-allowed"
  /** The chain refused: the acting account has too few Resource Credits. */
  | "rc-exhausted"
  /** The chain refused: the app account is not in the account's posting authority (revoked). */
  | "authority-missing"
  /** The chain refused for another reason. */
  | "rejected"
  /** IMAGE_UPLOAD_ENABLED is not true: image uploads are off (posting may still be on). */
  | "image-upload-off"
  /** No node answered; the transaction may or may not have reached the chain. */
  | "unavailable";

export class SignerError extends Error {
  readonly kind: SignerErrorKind;
  /** The transaction id when one was signed (broadcast failures), for the audit. */
  readonly txId: string | null;
  /** For "rejected": the chain rule the operation broke, when the node's message names one. */
  readonly rule: ChainRule | null;

  constructor(kind: SignerErrorKind, txId: string | null = null, rule: ChainRule | null = null) {
    super(`signer: ${kind}`);
    this.name = "SignerError";
    this.kind = kind;
    this.txId = txId;
    this.rule = rule;
  }
}

export interface SignerDeps {
  /** The kill switch: false stops all signing at once. Read on every call. */
  enabled: () => boolean;
  /** Image uploads' own switch (on top of `enabled`). Read on every call. */
  imageUploadEnabled: () => boolean;
  /** The app account: the name image uploads are signed for (the key is its posting key). */
  appAccount: string;
  /** The WIF key from the environment, or null. Read once, on first use. */
  readKey: () => string | null;
  getHeadBlock: () => Promise<HeadBlock>;
  broadcast: (transaction: unknown) => Promise<void>;
  /** Errors from `broadcast`: their kind ("rpc" = the chain refused) and message. */
  describeError: (error: unknown) => { refused: boolean; message: string };
  onKeyInvalid?: () => void;
}

/**
 * What the signing DAL confirms from our own records for one transaction: the 3Speak assets our server
 * issued an upload token for to the acting account, not yet published (video_upload). Only with one
 * of them may a transaction carry the 3Speak reward split.
 */
export interface SigningContext {
  issuedVideoAssets?: readonly string[];
  /**
   * A cross-post the signing DAL checked right before (src/domain/cross-post/cross-post.data.ts): the
   * original is a live root post on chain, visible under our public rules, not itself a cross-post, and
   * in another community than `community`; the account may post in `community`; and the cross-post's
   * derived permlink is not on chain yet, so its comment is NEW, never an edit. `title` is the
   * original's. Only with it may a transaction carry a cross-post's declined payout.
   */
  crossPost?: { original: { author: string; permlink: string; title: string; community: string | null }; community: string };
  /**
   * The transaction publishes a NEW root post (the registry's `post` action, never an edit or any
   * other action). Only with it may the post be followed by its author's own reblog (`withoutOwnReblog`).
   */
  newRootPost?: boolean;
}

export interface Signer {
  status(): SignerStatus;
  /**
   * Signs `operations` in one transaction with the app account's key and broadcasts it. Throws
   * SignerError. With `account` (the session's account; the signing DAL always passes it), every
   * operation must act for exactly that account.
   */
  signAndBroadcast(operations: readonly HiveOperation[], account?: string, context?: SigningContext): Promise<{ txId: string }>;
  /**
   * Signs the image hoster's upload challenge for exactly these file bytes (SHA-256 of
   * "ImageSigningChallenge" + bytes, computed inside the key holder) for an upload under the app
   * account's name. Nothing else can be signed through it: not a transaction, not a chosen digest.
   * Needs both switches on. Throws SignerError. The signature is a credential for this one file:
   * the caller sends it to the hoster and never logs or stores it.
   */
  signImageUpload(image: Uint8Array): { account: string; signature: string };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Exactly these keys, no more, no fewer. */
const hasKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const isName = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 3 && value.length <= MAX_ACCOUNT_LENGTH && /^[a-z][a-z0-9.-]*$/.test(value);
const isLink = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= MAX_PERMLINK_LENGTH && /^[a-z0-9][a-z0-9._-]*$/.test(value);
const bytes = (text: string) => Buffer.byteLength(text, "utf8");
/** An asset text with exactly `precision` decimals ("1.000 HIVE", "0.000000 VESTS"). */
const isAssetText = (value: unknown, precision: number, symbol: string): value is string =>
  typeof value === "string" && new RegExp(`^\\d{1,15}\\.\\d{${precision}} ${symbol}$`).test(value);

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** A root post's category: a plain tag or community name (no dots or underscores, as new content writes). */
const isCategory = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 1 && value.length < MAX_PERMLINK_LENGTH && /^[a-z0-9][a-z0-9-]*$/.test(value);

const isStringList = (value: unknown, maxItemLength: number, pattern?: RegExp): value is string[] =>
  Array.isArray(value) &&
  value.length <= MAX_METADATA_LIST &&
  value.every((item) => typeof item === "string" && item.length >= 1 && item.length <= maxItemLength && (pattern === undefined || pattern.test(item)));

/**
 * A 3Speak upload's `video` block exactly as this app writes it (threeSpeakVideoBlock): `platform`,
 * `url`, `reusable` false, an optional https `thumbnail`, and `info` with `platform`, `author` = the
 * post's author, `permlink` an asset name, `title`, an optional whole `duration`, and `sourceMap`
 * naming the thumbnail (or empty); `url` the canonical player URL for that author and asset.
 */
function isThreeSpeakVideoBlock(video: unknown, author: string): video is { url: string; info: { permlink: string } } {
  if (!isPlainObject(video) || !(hasKeys(video, ["platform", "url", "reusable", "info"]) || hasKeys(video, ["platform", "url", "reusable", "thumbnail", "info"]))) return false;
  const { platform, url, reusable, thumbnail, info } = video;
  if (platform !== "3speak" || reusable !== false || !isPlainObject(info)) return false;
  if (thumbnail !== undefined && (typeof thumbnail !== "string" || !thumbnail.startsWith("https://") || thumbnail.length > MAX_METADATA_ITEM_LENGTH)) return false;
  if (!(hasKeys(info, ["platform", "author", "permlink", "title", "sourceMap"]) || hasKeys(info, ["platform", "author", "permlink", "title", "duration", "sourceMap"]))) return false;
  const { author: owner, permlink, title, duration, sourceMap } = info;
  if (info.platform !== "3speak" || owner !== author || typeof permlink !== "string" || !THREESPEAK_ASSET_PATTERN.test(permlink)) return false;
  if (url !== threeSpeakEmbedUrl(author, permlink) || typeof title !== "string" || bytes(title) > MAX_TITLE_BYTES) return false;
  if (duration !== undefined && !(typeof duration === "number" && Number.isInteger(duration) && duration >= 0 && duration <= 86_400)) return false;
  if (!Array.isArray(sourceMap)) return false;
  if (thumbnail === undefined) return sourceMap.length === 0;
  const [source] = sourceMap;
  return sourceMap.length === 1 && isPlainObject(source) && hasKeys(source, ["url", "type"]) && source.url === thumbnail && source.type === "thumbnail";
}

/** A comment_options body's keys, exactly (both allowed forms). */
const COMMENT_OPTIONS_KEYS = ["author", "permlink", "max_accepted_payout", "percent_hbd", "allow_votes", "allow_curation_rewards", "extensions"];

/**
 * The mandatory 3Speak reward split for `author`/`permlink`, exactly: max payout 1,000,000 HBD,
 * 50 % HBD, votes and curation allowed, and one extension listing exactly THREESPEAK_BENEFICIARIES
 * (encoder.pay 100, threespeakfund 1000, sorted by account) and nothing else.
 */
function isThreeSpeakOptions(body: unknown, author: string, permlink: string): boolean {
  if (!isPlainObject(body) || !hasKeys(body, COMMENT_OPTIONS_KEYS) || body.author !== author || body.permlink !== permlink) return false;
  if (body.max_accepted_payout !== "1000000.000 HBD" || body.percent_hbd !== 10000 || body.allow_votes !== true || body.allow_curation_rewards !== true) return false;
  const { extensions } = body;
  if (!Array.isArray(extensions) || extensions.length !== 1) return false;
  const [extension] = extensions;
  if (!Array.isArray(extension) || extension.length !== 2 || extension[0] !== 0 || !isPlainObject(extension[1]) || !hasKeys(extension[1], ["beneficiaries"])) return false;
  const list: unknown = extension[1].beneficiaries;
  return (
    Array.isArray(list) &&
    list.length === THREESPEAK_BENEFICIARIES.length &&
    THREESPEAK_BENEFICIARIES.every(({ account, weight }, index) => {
      const entry: unknown = list[index];
      return isPlainObject(entry) && hasKeys(entry, ["account", "weight"]) && entry.account === account && entry.weight === weight;
    })
  );
}

/**
 * A transaction carrying comment_options is signable only as a 3Speak publication: exactly a
 * `comment` then its `comment_options`, the options being the mandatory split for that same author
 * and permlink, the comment's metadata carrying the author's own 3Speak video block, its body leading
 * with that video's player URL, and the asset one the caller confirmed (`context.issuedVideoAssets`).
 * The comment itself must still pass its own shape check (isSignableBatch).
 */
function isThreeSpeakPublication(operations: readonly HiveOperation[], { issuedVideoAssets = [] }: SigningContext): boolean {
  if (operations.length !== 2) return false;
  const [[commentName, comment], [optionsName, options]] = operations;
  if (commentName !== "comment" || optionsName !== "comment_options" || !isPlainObject(comment)) return false;
  const { author, permlink, body, json_metadata: metadata } = comment;
  if (typeof author !== "string" || typeof permlink !== "string" || typeof body !== "string" || typeof metadata !== "string") return false;
  if (!isThreeSpeakOptions(options, author, permlink)) return false;
  const parsed = parseJson(metadata);
  if (!isPlainObject(parsed) || !isThreeSpeakVideoBlock(parsed.video, author) || !body.startsWith(parsed.video.url)) return false;
  return issuedVideoAssets.includes(parsed.video.info.permlink);
}

/**
 * A cross-post's payout options for `author`/`permlink`, exactly: CROSS_POST_PAYOUT (max 0.000 HBD,
 * 100 % HBD, votes allowed, curation off) and no extensions, so no beneficiaries and no other amount.
 */
function isCrossPostOptions(body: unknown, author: string, permlink: string): boolean {
  if (!isPlainObject(body) || !hasKeys(body, COMMENT_OPTIONS_KEYS) || body.author !== author || body.permlink !== permlink) return false;
  const { max_accepted_payout: max, percent_hbd: hbd, allow_votes: votes, allow_curation_rewards: curation } = CROSS_POST_PAYOUT;
  if (body.max_accepted_payout !== max || body.percent_hbd !== hbd || body.allow_votes !== votes || body.allow_curation_rewards !== curation) return false;
  return Array.isArray(body.extensions) && body.extensions.length === 0;
}

/**
 * A cross-post's body for `account`: exactly the lead line naming the checked original, or the lead,
 * the separator and a message that is not blank, has no surrounding space (the builder trims it) and
 * is at most MAX_CROSS_POST_MESSAGE_BYTES.
 */
function isCrossPostBody(body: string, original: { author: string; permlink: string }, account: string): boolean {
  const lead = crossPostLead(original, account);
  if (body === lead) return true;
  const start = lead + CROSS_POST_MESSAGE_SEPARATOR;
  if (!body.startsWith(start)) return false;
  const message = body.slice(start.length);
  return message !== "" && message.trim() === message && bytes(message) <= MAX_CROSS_POST_MESSAGE_BYTES;
}

/**
 * A transaction is signable as a cross-post only in this exact form, and only with the caller's check
 * (`context.crossPost`, filled by the signing DAL alone):
 * - exactly two operations: a `comment`, then its `comment_options` (same author and permlink);
 * - the comment is a root post (`parent_author` "") in the checked community, which is a community
 *   and not the original's; its permlink is the one derived from the original (`crossPostPermlink`);
 *   its title is the original's (not blank, within the limit); its body is the lead line naming the
 *   original and the author (`isCrossPostBody`); its json_metadata is exactly `app` (a short string),
 *   `tags: ["cross-post"]`, `original_author` and `original_permlink` naming the checked original;
 * - the options are exactly the declined payout (`isCrossPostOptions`).
 * The comment is NEW: the check confirmed the derived permlink is not on chain. Returns the author.
 */
function crossPostAuthor(operations: readonly HiveOperation[], { crossPost }: SigningContext): string | null {
  if (crossPost === undefined || operations.length !== 2) return null;
  const { original, community } = crossPost;
  const [[commentName, comment], [optionsName, options]] = operations;
  if (commentName !== "comment" || optionsName !== "comment_options" || !isPlainObject(comment)) return null;
  const keys = ["parent_author", "parent_permlink", "author", "permlink", "title", "body", "json_metadata"];
  if (!hasKeys(comment, keys)) return null;
  const { parent_author: parentAuthor, parent_permlink: parentPermlink, author, permlink, title, body, json_metadata: metadata } = comment;
  if (parentAuthor !== "" || parentPermlink !== community || !/^hive-\d{1,10}$/.test(community) || community === original.community) return null;
  if (!isName(author) || permlink !== crossPostPermlink(original.permlink, community) || !isLink(permlink)) return null;
  if (typeof title !== "string" || title !== original.title || title.trim() === "" || bytes(title) > MAX_TITLE_BYTES) return null;
  if (typeof body !== "string" || !isCrossPostBody(body, original, author)) return null;
  if (typeof metadata !== "string" || bytes(metadata) > MAX_JSON_METADATA_BYTES) return null;
  const parsed = parseJson(metadata);
  if (!isPlainObject(parsed) || !hasKeys(parsed, ["app", "tags", "original_author", "original_permlink"])) return null;
  const { app, tags } = parsed;
  if (typeof app !== "string" || app.length === 0 || app.length > MAX_APP_LENGTH) return null;
  if (!Array.isArray(tags) || tags.length !== 1 || tags[0] !== CROSS_POST_TAG) return null;
  if (parsed.original_author !== original.author || parsed.original_permlink !== original.permlink) return null;
  return isCrossPostOptions(options, author, permlink) ? author : null;
}

/**
 * A root post's json_metadata, exactly as this app writes it (commentMetadata): only the keys
 * `app`, `format` ("markdown"), `tags`, `users`, `links`, `image` and a 3Speak `video` block for
 * the author's own asset; each list at most 10 short strings; tags are topic tags (letters, digits,
 * hyphens). A community post's first tag is its community (its category).
 */
function isRootPostMetadata(metadata: unknown, category: string, author: string): boolean {
  if (!isPlainObject(metadata) || !Object.keys(metadata).every((key) => ROOT_METADATA_KEYS.has(key))) return false;
  const { app, format, tags, users, links, image, video } = metadata;
  if (video !== undefined && !isThreeSpeakVideoBlock(video, author)) return false;
  if (typeof app !== "string" || app.length === 0 || app.length > MAX_APP_LENGTH || format !== "markdown") return false;
  if (tags !== undefined && !isStringList(tags, MAX_METADATA_TAG_LENGTH, /^[\p{L}\p{N}-]+$/u)) return false;
  if (users !== undefined && !isStringList(users, MAX_ACCOUNT_LENGTH)) return false;
  if (links !== undefined && !isStringList(links, MAX_METADATA_ITEM_LENGTH)) return false;
  if (image !== undefined && !isStringList(image, MAX_METADATA_ITEM_LENGTH)) return false;
  if (/^hive-\d+$/.test(category) && (!Array.isArray(tags) || tags[0] !== category)) return false;
  return true;
}

/**
 * A reblog's body under the `follow` id: exactly `{ account, author, permlink }` (reblog) or
 * `{ account, author, permlink, delete: "delete" }` (undo), `account` = the posting account,
 * `author` another valid account (one's own post only through `withoutOwnReblog`), `permlink` a valid link.
 */
function isReblogBody(body: unknown, account: string): boolean {
  if (!isPlainObject(body)) return false;
  const undo = hasKeys(body, ["account", "author", "permlink", "delete"]);
  if (!undo && !hasKeys(body, ["account", "author", "permlink"])) return false;
  if (undo && body.delete !== "delete") return false;
  return body.account === account && isName(body.author) && body.author !== account && isLink(body.permlink);
}

/** The exact payloads of the allow-listed custom_json ids, for the one posting account `account`. */
const CUSTOM_JSON_SHAPES: Readonly<Record<string, (payload: unknown, account: string) => boolean>> = {
  /** `["like" | "unlike", { account, author, permlink, app? }]` (LIKES_SPEC §2). */
  like: (payload, account) => {
    if (!Array.isArray(payload) || payload.length !== 2 || (payload[0] !== "like" && payload[0] !== "unlike")) return false;
    const body = payload[1];
    if (!isPlainObject(body) || !(hasKeys(body, ["account", "author", "permlink"]) || hasKeys(body, ["account", "author", "permlink", "app"]))) return false;
    return body.account === account && isName(body.author) && isLink(body.permlink) && (body.app === undefined || typeof body.app === "string");
  },
  /**
   * `["follow", { follower, following, what: ["blog"] | [] }]`: follow and unfollow only (no mute or blacklist);
   * or a reblog (`isReblogBody`), which hivemind reads from the same id.
   */
  follow: (payload, account) => {
    if (Array.isArray(payload) && payload.length === 2 && payload[0] === "reblog") return isReblogBody(payload[1], account);
    if (!Array.isArray(payload) || payload.length !== 2 || payload[0] !== "follow") return false;
    const body = payload[1];
    if (!isPlainObject(body) || !hasKeys(body, ["follower", "following", "what"])) return false;
    const { what } = body;
    const whatAllowed = Array.isArray(what) && (what.length === 0 || (what.length === 1 && what[0] === "blog"));
    return body.follower === account && isName(body.following) && body.following !== account && whatAllowed;
  },
  /** `["subscribe" | "unsubscribe", { community }]`: no roles, pins, mutes or flair. */
  community: (payload) => {
    if (!Array.isArray(payload) || payload.length !== 2 || (payload[0] !== "subscribe" && payload[0] !== "unsubscribe")) return false;
    const body = payload[1];
    return isPlainObject(body) && hasKeys(body, ["community"]) && typeof body.community === "string" && /^hive-\d{1,10}$/.test(body.community);
  },
};

/** The custom_json id reblogs are signed under (condenser's, shared with follows). */
const REBLOG_ID = "follow";

/**
 * The batch without its last operation when that operation is the author's own reblog of the new
 * community post the batch publishes, else the batch unchanged (and a reblog of one's own post is then
 * refused by `isReblogBody`). Exactly, and only with `context.newRootPost`:
 * - two or three operations: a `comment`, optionally a `comment_options`, then one `custom_json`;
 * - the comment is a root post (`parent_author` "") whose category is a community (`hive-NNN`);
 * - the custom_json is id `follow`, no active auths, posting auths exactly [the comment's author],
 *   and its json exactly `["reblog", { account, author, permlink }]` with `account` and `author` the
 *   comment's author and `permlink` the comment's permlink: no `delete`, no other key.
 * What remains must still pass every other rule (`signableBatchAccount`): the comment its own shape,
 * the options only as a 3Speak publication.
 */
function withoutOwnReblog(operations: readonly HiveOperation[], { newRootPost = false }: SigningContext): readonly HiveOperation[] {
  if (!newRootPost || (operations.length !== 2 && operations.length !== 3)) return operations;
  const [commentName, comment] = operations[0];
  const [reblogName, reblog] = operations[operations.length - 1];
  if (commentName !== "comment" || reblogName !== "custom_json" || !isPlainObject(comment) || !isPlainObject(reblog)) return operations;
  if (operations.length === 3 && operations[1][0] !== "comment_options") return operations;
  const { parent_author: parentAuthor, parent_permlink: category, author, permlink } = comment;
  if (parentAuthor !== "" || typeof category !== "string" || !/^hive-\d{1,10}$/.test(category) || !isName(author) || !isLink(permlink)) return operations;
  if (!hasKeys(reblog, ["required_auths", "required_posting_auths", "id", "json"]) || reblog.id !== REBLOG_ID) return operations;
  const { required_auths: active, required_posting_auths: posting, json } = reblog;
  if (!Array.isArray(active) || active.length !== 0 || !Array.isArray(posting) || posting.length !== 1 || posting[0] !== author) return operations;
  const payload = typeof json === "string" && json.length <= MAX_CUSTOM_JSON_LENGTH ? parseJson(json) : undefined;
  if (!Array.isArray(payload) || payload.length !== 2 || payload[0] !== "reblog" || !isPlainObject(payload[1])) return operations;
  const body = payload[1];
  const own = hasKeys(body, ["account", "author", "permlink"]) && body.account === author && body.author === author && body.permlink === permlink;
  return own ? operations.slice(0, -1) : operations;
}

/** The account an allow-listed operation acts for, or null when its shape is not allowed. */
export function signableAccount(operation: HiveOperation): string | null {
  const [name, body] = operation;
  if (!SIGNABLE_OPERATIONS.has(name) || !isPlainObject(body)) return null;
  switch (name) {
    case "custom_json": {
      const { required_auths: active, required_posting_auths: posting, id, json } = body;
      if (!hasKeys(body, ["required_auths", "required_posting_auths", "id", "json"])) return null;
      if (!Array.isArray(active) || active.length !== 0 || !Array.isArray(posting) || posting.length !== 1) return null;
      const [account] = posting;
      if (!isName(account) || typeof id !== "string" || !SIGNABLE_CUSTOM_JSON_IDS.has(id)) return null;
      if (typeof json !== "string" || json.length > MAX_CUSTOM_JSON_LENGTH) return null;
      return CUSTOM_JSON_SHAPES[id](parseJson(json), account) ? account : null;
    }
    case "vote": {
      const { voter, author, permlink, weight } = body;
      if (!hasKeys(body, ["voter", "author", "permlink", "weight"])) return null;
      const weightOk = typeof weight === "number" && Number.isInteger(weight) && Math.abs(weight) <= FULL_WEIGHT;
      return isName(voter) && isName(author) && isLink(permlink) && weightOk ? voter : null;
    }
    case "comment": {
      const keys = ["parent_author", "parent_permlink", "author", "permlink", "title", "body", "json_metadata"];
      if (!hasKeys(body, keys)) return null;
      const { parent_author: parentAuthor, parent_permlink: parentPermlink, author, permlink, title, body: text, json_metadata: metadata } = body;
      if (!isName(author) || !isLink(permlink)) return null;
      if (typeof title !== "string" || bytes(title) > MAX_TITLE_BYTES) return null;
      if (typeof text !== "string" || text.trim() === "" || bytes(text) > MAX_COMMENT_BODY_BYTES) return null;
      if (typeof metadata !== "string" || bytes(metadata) > MAX_JSON_METADATA_BYTES) return null;
      const parsed = parseJson(metadata);
      if (parentAuthor === "") {
        // A root post (new or edited): a title, a plain category, and only the metadata this app writes.
        if (!isCategory(parentPermlink) || title.trim() === "" || !isRootPostMetadata(parsed, parentPermlink, author)) return null;
        return author;
      }
      // A reply or its edit.
      if (!isName(parentAuthor) || !isLink(parentPermlink) || !isPlainObject(parsed)) return null;
      return author;
    }
    case "claim_reward_balance": {
      const { account, reward_hive: hive, reward_hbd: hbd, reward_vests: vests } = body;
      if (!hasKeys(body, ["account", "reward_hive", "reward_hbd", "reward_vests"]) || !isName(account)) return null;
      if (!isAssetText(hive, 3, "HIVE") || !isAssetText(hbd, 3, "HBD") || !isAssetText(vests, 6, "VESTS")) return null;
      return [hive, hbd, vests].some((text) => /[1-9]/.test(text.split(" ")[0])) ? account : null;
    }
    case "account_update2": {
      // A profile update only: exactly these four keys, so no owner / active / posting / memo_key;
      // `json_metadata` empty (the chain leaves it unchanged); the posting metadata a JSON object
      // with a `profile` object, within the size cap; no extensions.
      const { account, json_metadata: legacy, posting_json_metadata: metadata, extensions } = body;
      if (!hasKeys(body, ["account", "json_metadata", "posting_json_metadata", "extensions"]) || !isName(account)) return null;
      if (legacy !== "" || !Array.isArray(extensions) || extensions.length !== 0) return null;
      if (typeof metadata !== "string" || bytes(metadata) > MAX_POSTING_JSON_METADATA_BYTES) return null;
      const parsed = parseJson(metadata);
      return isPlainObject(parsed) && isPlainObject(parsed.profile) ? account : null;
    }
    case "delete_comment": {
      const { author, permlink } = body;
      return hasKeys(body, ["author", "permlink"]) && isName(author) && isLink(permlink) ? author : null;
    }
    default:
      return null;
  }
}

/** Whether one operation has an allow-listed shape: a posting-level operation for exactly one account. */
export function isSignableOperation(operation: HiveOperation): boolean {
  return signableAccount(operation) !== null;
}

/**
 * The one account a batch acts for when it is signable, else null: a checked cross-post
 * (`crossPostAuthor`, its own exact form), or 1 to MAX_OPERATIONS_PER_TRANSACTION allow-listed
 * operations all acting for the same account, with comment_options only as a 3Speak publication
 * (`isThreeSpeakPublication`); a new community post may end with its author's own reblog of it
 * (`withoutOwnReblog`), the rest being checked as if it were not there.
 */
export function signableBatchAccount(operations: readonly HiveOperation[], context: SigningContext = {}): string | null {
  if (operations.length === 0 || operations.length > MAX_OPERATIONS_PER_TRANSACTION) return null;
  const crossPoster = crossPostAuthor(operations, context);
  if (crossPoster !== null) return crossPoster;
  const publication = withoutOwnReblog(operations, context);
  const withoutOptions = publication.filter(([name]) => name !== "comment_options");
  if (withoutOptions.length !== publication.length && !isThreeSpeakPublication(publication, context)) return null;
  const accounts = new Set(withoutOptions.map(signableAccount));
  const [only] = accounts;
  return accounts.size === 1 && only !== null && only !== undefined ? only : null;
}

/** Whether a batch is signable (`signableBatchAccount`). */
export function isSignableBatch(operations: readonly HiveOperation[], context: SigningContext = {}): boolean {
  return signableBatchAccount(operations, context) !== null;
}

const chainTime = (date: Date) => date.toISOString().slice(0, 19);

export function createSigner(deps: SignerDeps): Signer {
  let key: SigningKey | null | undefined;

  const loadKey = (): SigningKey | "not-configured" | "invalid-key" => {
    if (key === undefined) {
      const wif = deps.readKey();
      if (wif === null) return "not-configured";
      key = loadSigningKey(wif);
      if (key === null) deps.onKeyInvalid?.();
    }
    return key ?? "invalid-key";
  };

  const status = (): SignerStatus => {
    if (!deps.enabled()) return "switched-off";
    const loaded = loadKey();
    return typeof loaded === "string" ? loaded : "ready";
  };

  return {
    status,
    async signAndBroadcast(operations, account, context = {}) {
      const current = status();
      if (current !== "ready") throw new SignerError(current);
      const actingFor = signableBatchAccount(operations, context);
      if (actingFor === null || (account !== undefined && actingFor !== account)) throw new SignerError("not-allowed");
      const signingKey = loadKey() as SigningKey;

      let head: HeadBlock;
      try {
        head = await deps.getHeadBlock();
      } catch {
        throw new SignerError("unavailable");
      }
      const unsigned: UnsignedTransaction = {
        ref_block_num: head.refBlockNum,
        ref_block_prefix: head.refBlockPrefix,
        expiration: chainTime(new Date(head.time.getTime() + TRANSACTION_EXPIRATION_MS)),
        operations,
        extensions: [],
      };
      const { transaction, txId } = signingKey.signTransaction(unsigned);

      // The kill switch is checked again right before the transaction leaves.
      if (!deps.enabled()) throw new SignerError("switched-off");
      try {
        await deps.broadcast(transaction);
      } catch (error) {
        const { refused, message } = deps.describeError(error);
        if (refused && isDuplicateTransactionError(message)) return { txId };
        if (!refused) throw new SignerError("unavailable", txId);
        if (isResourceCreditError(message)) throw new SignerError("rc-exhausted", txId);
        if (isMissingAuthorityError(message)) throw new SignerError("authority-missing", txId);
        throw new SignerError("rejected", txId, chainRuleOf(message));
      }
      return { txId };
    },
    signImageUpload(image) {
      const current = status();
      if (current !== "ready") throw new SignerError(current);
      if (!deps.imageUploadEnabled()) throw new SignerError("image-upload-off");
      if (!(image instanceof Uint8Array) || image.byteLength === 0) throw new SignerError("not-allowed");
      const signingKey = loadKey() as SigningKey;
      return { account: deps.appAccount, signature: signingKey.signImageUpload(image) };
    },
  };
}

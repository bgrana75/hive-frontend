import { z } from "zod";

import { contentKey, contentTargetSchema } from "@/domain/content/content";
import type { PostSummary } from "@/domain/post/post";
import type { SnapSummary } from "@/domain/snap/snap";
import { decodeAccountKeyCursor, encodeAccountKeyCursor, ISO_TIME_KEY, toUserRef, type UserRef } from "@/domain/user/user";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";
import { postingCustomJson, type CustomJsonOperation } from "@/lib/hive-operations";

/**
 * The on-chain like (docs/LIKES_SPEC.md): parsing and state rules. Pure; the ingest
 * (`like.data.ts`) feeds it operations and applies what it returns.
 */

/** The custom_json id of the like operation (LIKES_SPEC §2). */
export const LIKE_CUSTOM_ID = "like";
/** Longest `app` value kept (LIKES_SPEC §3 rule 4). */
export const MAX_LIKE_APP_LENGTH = 64;

/** A custom_json operation as read from the chain. */
export interface RawLikeOperation {
  /** Operation id, chain order (block, then position). Exceeds JS safe integers: text. */
  id: string;
  timestamp: Date;
  requiredPostingAuths: unknown;
  json: string;
}

/** An operation that passed LIKES_SPEC §3 rules 1, 2, 4 and 5. Rule 3 needs the chain: see planLikeChanges. */
export interface LikeOperation {
  opId: string;
  timestamp: Date;
  action: "like" | "unlike";
  account: string;
  author: string;
  permlink: string;
  app: string | null;
}

export interface LikeRecord {
  account: string;
  author: string;
  permlink: string;
  opId: string;
  likedAt: Date;
  app: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * Parses one operation, or returns null when LIKES_SPEC §3 says to ignore it:
 * 1. `json` is a two-element array whose first element is `like` or `unlike`;
 * 2. `account` equals the single entry of `required_posting_auths`;
 * 3. (shape only) `author` and `permlink` are non-empty strings;
 * 4. `app`, when present, is a string of at most 64 characters, else it is treated as absent;
 * 5. unknown extra fields are ignored.
 */
export function parseLikeOperation(raw: RawLikeOperation): LikeOperation | null {
  let payload: unknown;
  try {
    payload = JSON.parse(raw.json);
  } catch {
    return null;
  }
  if (!Array.isArray(payload) || payload.length !== 2) return null;
  const [action, body] = payload;
  if ((action !== "like" && action !== "unlike") || !isRecord(body)) return null;

  const { account, author, permlink, app } = body;
  if (!isName(account) || !isName(author) || !isName(permlink)) return null;

  const auths = raw.requiredPostingAuths;
  if (!Array.isArray(auths) || auths.length !== 1 || auths[0] !== account) return null;

  const validApp = typeof app === "string" && app.length <= MAX_LIKE_APP_LENGTH ? app : null;
  return {
    opId: raw.id,
    timestamp: raw.timestamp,
    action,
    account,
    author,
    permlink,
    app: validApp,
  };
}

/** Key of a like (account, author, permlink). */
export const likeKey = (account: string, author: string, permlink: string) =>
  `${account} ${contentKey(author, permlink)}`;

export interface LikeChanges {
  /** Likes to store. */
  inserts: LikeRecord[];
  /** Likes to remove. */
  deletes: { account: string; author: string; permlink: string }[];
  /** Change of the like count per target key; zero changes are left out. */
  countDeltas: Map<string, { author: string; permlink: string; delta: number }>;
}

/**
 * Applies a page of parsed operations to the current likes, per LIKES_SPEC §3.
 *
 * - Rule 3: an operation counts only if its target existed at that time: `targetCreatedAt` has the
 *   target's creation time (keyed with `contentKey`), and it is not after the operation. Others are ignored entirely.
 * - The latest valid operation per (account, author, permlink) in chain order sets the state.
 * - Repeats change nothing: liking an already liked target keeps the original like.
 *
 * `current` holds the stored likes for the keys in this page (keyed with `likeKey`).
 */
export function planLikeChanges(
  operations: readonly LikeOperation[],
  targetCreatedAt: ReadonlyMap<string, Date>,
  current: ReadonlySet<string>,
): LikeChanges {
  const latest = new Map<string, LikeOperation>();
  const ordered = [...operations].sort((a, b) => compareOpIds(a.opId, b.opId));
  for (const operation of ordered) {
    const created = targetCreatedAt.get(contentKey(operation.author, operation.permlink));
    if (created === undefined || created.getTime() > operation.timestamp.getTime()) continue;
    latest.set(likeKey(operation.account, operation.author, operation.permlink), operation);
  }

  const changes: LikeChanges = { inserts: [], deletes: [], countDeltas: new Map() };
  const bump = (author: string, permlink: string, delta: number) => {
    const key = contentKey(author, permlink);
    const entry = changes.countDeltas.get(key) ?? { author, permlink, delta: 0 };
    entry.delta += delta;
    if (entry.delta === 0) changes.countDeltas.delete(key);
    else changes.countDeltas.set(key, entry);
  };

  for (const [key, { action, account, author, permlink, opId, timestamp, app }] of latest) {
    const liked = current.has(key);
    if (action === "like" && !liked) {
      changes.inserts.push({ account, author, permlink, opId, likedAt: timestamp, app });
      bump(author, permlink, 1);
    } else if (action === "unlike" && liked) {
      changes.deletes.push({ account, author, permlink });
      bump(author, permlink, -1);
    }
  }
  return changes;
}

/** Orders operation ids numerically; they are decimal text beyond Number's exact range. */
export function compareOpIds(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// Likes from this app (LIKES_SPEC §6): building the operation, pending likes, the viewer's state.

export type LikeAction = LikeOperation["action"];

/** A Hive comment (post, snap or reply) that can be liked. */
export interface LikeTarget {
  author: string;
  permlink: string;
}

/** A like target from outside (an action or request body), validated by the chain's identifier rules. */
export const likeTargetSchema = contentTargetSchema;

/** Most items one viewer-state request may ask about (a feed page, or a comment page with replies). */
export const MAX_LIKE_STATE_TARGETS = 200;

/** One like or unlike the user asked for. */
export interface LikeIntent extends LikeTarget {
  action: LikeAction;
}

/**
 * The `json` of a like operation (LIKES_SPEC §2), exactly as the indexer above parses it. `app` is
 * this app's name (SITE.likeApp); the spec makes it optional and untrusted.
 */
export function likeOperationJson(account: string, { author, permlink, action }: LikeIntent, app: string): string {
  return JSON.stringify([action, { account, author, permlink, app }]);
}

/**
 * The `like` custom_json operations for a batch of intents, one per intent, for ONE transaction.
 * The one builder: the wallet path (like.chain.ts) and the server signer (signing builders) both
 * use it, so both send exactly the same operations.
 */
export function likeOperations(account: string, intents: readonly LikeIntent[], app: string): CustomJsonOperation[] {
  return intents.map((intent) => postingCustomJson(account, LIKE_CUSTOM_ID, likeOperationJson(account, intent, app)));
}

/**
 * At most this many like operations go into one transaction (one wallet approval). Hive accepts
 * several custom_json operations per transaction; the cap keeps a batch small and well inside the
 * chain's per-block limits on custom operations per account.
 */
export const MAX_LIKES_PER_TRANSACTION = 5;

/** A batch of like intents from outside (an action input), at most one transaction's worth. */
export const likeIntentsSchema = z
  .array(likeTargetSchema.extend({ action: z.enum(["like", "unlike"]) }))
  .min(1)
  .max(MAX_LIKES_PER_TRANSACTION);

/** A pending like no ingest has confirmed after this long is dropped (it never reached the chain). */
export const PENDING_LIKE_TTL_MS = 15 * 60_000;
/** Clock slack between our server's time and block time when matching a pending like to its operation. */
export const PENDING_LIKE_SKEW_MS = 2 * 60_000;

export interface PendingLikeRecord extends LikeIntent {
  account: string;
  createdAt: Date;
}

/**
 * Whether an operation seen on chain settles a pending like for the same (account, author,
 * permlink): the same action from around the time we recorded it or later, or any operation
 * clearly after it (the chain's latest operation wins, LIKES_SPEC §3). An older operation for the
 * same key (a like from last week, before today's pending unlike) does not.
 */
export function settlesPending(pending: PendingLikeRecord, operation: LikeOperation): boolean {
  const created = pending.createdAt.getTime();
  const at = operation.timestamp.getTime();
  if (operation.action === pending.action) return at >= created - PENDING_LIKE_SKEW_MS;
  return at > created + PENDING_LIKE_SKEW_MS;
}

/** The pending likes a page of operations settles (operations shape-valid; target existence not needed). */
export function pendingSettledBy(
  pending: readonly PendingLikeRecord[],
  operations: readonly LikeOperation[],
): PendingLikeRecord[] {
  const byKey = new Map<string, LikeOperation[]>();
  for (const operation of operations) {
    const key = likeKey(operation.account, operation.author, operation.permlink);
    byKey.set(key, [...(byKey.get(key) ?? []), operation]);
  }
  return pending.filter((entry) =>
    (byKey.get(likeKey(entry.account, entry.author, entry.permlink)) ?? []).some((operation) => settlesPending(entry, operation)),
  );
}

/** What the logged-in viewer sees for one item: whether they like it, and its count. */
export interface LikeViewerState {
  liked: boolean;
  count: number;
}

/**
 * The viewer's state for one item from the indexed count, whether the index holds the viewer's
 * like, and the viewer's own pending action (if any). A pending action changes only this viewer's
 * view: their heart, and the count by one, until the ingest confirms it or it expires.
 */
export function viewerLikeState(indexedCount: number, indexedLiked: boolean, pending: LikeAction | null): LikeViewerState {
  const liked = pending === null ? indexedLiked : pending === "like";
  const delta = liked === indexedLiked ? 0 : liked ? 1 : -1;
  return { liked, count: Math.max(0, indexedCount + delta) };
}

// ---------------------------------------------------------------------------------------------
// What an account liked (its profile's Likes tab). Likes are public on chain.

/** A liked post or snap, as its normal card shows it, with when it was liked. */
export type LikedItem = { key: string; likedAt: string } & (
  | { kind: "post"; post: PostSummary }
  | { kind: "snap"; snap: SnapSummary }
);

/** One page of an account's likes, newest like first. */
export interface LikedPage {
  items: LikedItem[];
  /** Opaque; pass back for the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was read at: the reference for time labels and payout state. */
  asOf: string;
}

/** Likes per page of the Likes tab. */
export const LIKED_PAGE_SIZE = 20;

/** Where a Likes page stopped: a keyset on the like's (likedAt, author, permlink), newest first. */
const likedCursorSchema = contentTargetSchema.extend({ likedAt: z.iso.datetime() });
export type LikedCursor = z.infer<typeof likedCursorSchema>;

/** Longest Likes cursor accepted (a permlink can be 256 characters). */
export const LIKED_CURSOR_MAX_LENGTH = 512;

export const encodeLikedCursor = (cursor: LikedCursor): string => toBase64Url(JSON.stringify(cursor));

/** The cursor, or null for anything malformed (= the first page). */
export function decodeLikedCursor(value: string | null | undefined): LikedCursor | null {
  if (!value || value.length > LIKED_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = likedCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Who liked an item (the list behind the heart's count; likes are public, read from our index)

/** Likers per page. */
export const LIKERS_PAGE_SIZE = 20;

export interface Liker {
  liker: UserRef;
  /** When the like was made (ISO). */
  likedAt: string;
}

export interface LikersPage {
  likers: Liker[];
  /** The cursor of the next page; null at the end. */
  next: string | null;
}

/** The keyset cursor after `liker`, newest first: "<time>~<account>". */
export const likersCursor = ({ liker, likedAt }: Liker): string => encodeAccountKeyCursor(new Date(likedAt).toISOString(), liker.name);

/** A cursor back to its parts; null for anything else. */
export function parseLikersCursor(cursor: string): { likedAt: string; account: string } | null {
  const parts = decodeAccountKeyCursor(cursor, ISO_TIME_KEY);
  return parts && { likedAt: parts.key, account: parts.account };
}

export const likersQuerySchema = contentTargetSchema.extend({ cursor: z.string().max(80).nullable().default(null) });
export type LikersQuery = z.input<typeof likersQuerySchema>;

/**
 * The likers list as the viewer should see it: their own like first when the heart says they like
 * it (the index catches up within a minute), and gone when they just took it back.
 */
export function withViewerLike(likers: readonly Liker[], viewer: string | null, liked: boolean, now: string): Liker[] {
  if (!viewer) return [...likers];
  const others = likers.filter(({ liker }) => liker.name !== viewer);
  if (!liked) return others;
  const own = likers.find(({ liker }) => liker.name === viewer) ?? { liker: toUserRef(viewer), likedAt: now };
  return [own, ...others];
}

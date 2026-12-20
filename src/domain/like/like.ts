import { contentKey } from "@/domain/content/content";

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

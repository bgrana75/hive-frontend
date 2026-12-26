import { z } from "zod";

import { contentKey, contentTargetSchema } from "@/domain/content/content";
import { compareOpIds } from "@/domain/like/like";
import { FOLLOW_CUSTOM_ID } from "@/domain/user/follow";
import { decodeAccountKeyCursor, encodeAccountKeyCursor, ISO_TIME_KEY, toUserRef, type UserRef } from "@/domain/user/user";
import { postingCustomJson, type CustomJsonOperation, type RawCustomJsonOperation } from "@/lib/hive-operations";

/**
 * Reblogs: sharing someone's post with one's followers, Hive's standard social operation. Pure; the
 * DAL is `reblog.data.ts` (the index our ingest keeps, the who-reblogged list), the viewer's own
 * state is in src/domain/viewer.
 *
 * The operation is a posting custom_json `["reblog", { account, author, permlink }]`, undone with
 * `delete: "delete"` in the same object. Hivemind indexes it under two ids, `follow` (Hive's
 * reference front-end, condenser) and `reblog` (other front-ends); measured on HafSQL for the 24 h
 * to 2026-12-24: 835 under `follow`, 595 under `reblog`, both in `hive_reblogs`. We write `follow`:
 * condenser's id, already the id of our follow action, so the signer's allow-listed ids do not grow.
 * The ingest reads both (REBLOG_INDEXED_IDS).
 *
 * Only root posts are reblogged here: hive.blog and PeakD offer it on posts only, and of 1,270
 * reblogs hivemind indexed in that day, 3 were of replies (one a snap). A reblogged snap would show
 * in followers' blogs as a reply out of its thread.
 */

/** The custom_json id this app writes reblogs under (condenser's; hivemind also reads `reblog`). */
export const REBLOG_CUSTOM_ID = FOLLOW_CUSTOM_ID;
/** The ids hivemind reads reblogs from, which the ingest indexes. */
export const REBLOG_INDEXED_IDS: readonly string[] = [FOLLOW_CUSTOM_ID, "reblog"];

/** Reblogging (true) or undoing a reblog (false) of a post, from outside (an action input). */
export const reblogInputSchema = contentTargetSchema.extend({ reblog: z.boolean() });
export type ReblogInput = z.infer<typeof reblogInputSchema>;

/**
 * `["reblog", { account, author, permlink }]`, or with `delete: "delete"` to undo, exactly as real
 * operations on chain (HafSQL, 2026-12-24). The one builder: the wallet path and the server signer
 * (SIGNING_BUILDERS) both use it, so both send the same bytes.
 */
export function reblogOperation(account: string, { author, permlink, reblog }: ReblogInput): CustomJsonOperation {
  const body = reblog ? { account, author, permlink } : { account, author, permlink, delete: "delete" };
  return postingCustomJson(account, REBLOG_CUSTOM_ID, JSON.stringify(["reblog", body]));
}

// ---------------------------------------------------------------------------------------------
// The index (the ingest's `reblogs` stream and the block source)

/** A reblog or undo that passed `parseReblogOperation`. */
export interface ReblogOperation {
  opId: string;
  timestamp: Date;
  account: string;
  author: string;
  permlink: string;
  undo: boolean;
}

/** A stored reblog. */
export interface ReblogRecord {
  account: string;
  author: string;
  permlink: string;
  opId: string;
  rebloggedAt: Date;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * One operation (from either id), or null when hivemind would not store it, or we do not:
 * 1. `json` is a two-element array whose first element is `reblog` and second an object;
 * 2. `account`, `author` and `permlink` are non-empty strings, and `account` is the single posting
 *    account that signed it (hivemind refuses a reblog in someone else's name);
 * 3. `delete: "delete"` makes it an undo; any other extra field is ignored.
 * A reblog of one's own post is kept: it is what puts a community post on its author's blog
 * (hivemind's blog leaves out community posts the account did not reblog; Ecency and PeakD write it
 * when posting into a community, and so do we, `showOnBlog` in post-operation.ts). Readers that mean
 * "shared by others" (the count, who reblogged, the interest profile) leave it out (`isOwnReblog`).
 * Whether the target exists is not checked: readers join the mirror, so a reblog of nothing never shows.
 */
export function parseReblogOperation(raw: RawCustomJsonOperation): ReblogOperation | null {
  let payload: unknown;
  try {
    payload = JSON.parse(raw.json);
  } catch {
    return null;
  }
  if (!Array.isArray(payload) || payload.length !== 2 || payload[0] !== "reblog" || !isRecord(payload[1])) return null;
  const { account, author, permlink } = payload[1];
  if (!isText(account) || !isText(author) || !isText(permlink)) return null;
  const auths = raw.requiredPostingAuths;
  if (!Array.isArray(auths) || auths.length !== 1 || auths[0] !== account) return null;
  return { opId: raw.id, timestamp: raw.timestamp, account, author, permlink, undo: payload[1].delete === "delete" };
}

/** Whether a reblog is its author's own (a post put on its author's blog), not a share by someone else. */
export const isOwnReblog = ({ account, author }: { account: string; author: string }): boolean => account === author;

/** Key of a reblog (account, author, permlink). */
export const reblogKey = (account: string, author: string, permlink: string) => `${account} ${contentKey(author, permlink)}`;

export interface ReblogChanges {
  inserts: ReblogRecord[];
  deletes: { account: string; author: string; permlink: string }[];
}

/**
 * Applies a page of operations to the stored reblogs (`current`, keyed with `reblogKey`): the
 * latest operation per key in chain order sets the state; reblogging an already reblogged post
 * keeps the first reblog's time (hivemind's ON CONFLICT DO NOTHING), an undo of nothing changes nothing.
 */
export function planReblogChanges(operations: readonly ReblogOperation[], current: ReadonlySet<string>): ReblogChanges {
  const latest = new Map<string, ReblogOperation>();
  for (const operation of [...operations].sort((a, b) => compareOpIds(a.opId, b.opId))) {
    latest.set(reblogKey(operation.account, operation.author, operation.permlink), operation);
  }
  const changes: ReblogChanges = { inserts: [], deletes: [] };
  for (const [key, { account, author, permlink, opId, timestamp, undo }] of latest) {
    const stored = current.has(key);
    if (!undo && !stored) changes.inserts.push({ account, author, permlink, opId, rebloggedAt: timestamp });
    else if (undo && stored) changes.deletes.push({ account, author, permlink });
  }
  return changes;
}

/**
 * Reblogs are kept this long by reblog time: the interest profile's lookback (PROFILE.lookbackDays),
 * so a reblog counts for its whole life as a signal. About 1,300 a day: ~230,000 short rows.
 */
export const REBLOG_RETENTION_DAYS = 180;

// ---------------------------------------------------------------------------------------------
// On a card: "Reblogged by @name" (the Following feed, the profile's Blog view)

/** Who brought a post into a feed by reblogging it, and how many others of the same set did too. */
export interface RebloggedBy {
  by: UserRef;
  others: number;
}

/**
 * The card's reblog line for a feed entry: the first reblogger (the feed is ordered by when the post
 * first reached it, so the earliest one), or none when the post is there on its own (its author is
 * followed, or it is the profile owner's own post). `rebloggers` oldest first; null or empty: none.
 */
export function rebloggedByOf(rebloggers: readonly string[] | null, authored: boolean): RebloggedBy | undefined {
  if (authored || !rebloggers || rebloggers.length === 0) return undefined;
  return { by: toUserRef(rebloggers[0]), others: rebloggers.length - 1 };
}

// ---------------------------------------------------------------------------------------------
// The Reblog control's count and the list behind it

/**
 * The count beside the Reblog control: the post's indexed count, plus the viewer's own change made
 * here (`shown` against `baseline`, what the viewer's state said before they pressed; unknown counts
 * as not reblogged). Null when the post has no count (read from the chain, outside our index).
 */
export function shownReblogCount(indexed: number | null, baseline: boolean | null, shown: boolean): number | null {
  if (indexed === null) return null;
  return Math.max(0, indexed + Number(shown) - Number(baseline ?? false));
}

/** Rebloggers per page. */
export const REBLOGGERS_PAGE_SIZE = 20;

export interface Reblogger {
  reblogger: UserRef;
  /** When they reblogged it (ISO). */
  rebloggedAt: string;
}

export interface RebloggersPage {
  rebloggers: Reblogger[];
  /** The cursor of the next page; null at the end. */
  next: string | null;
}

/** The keyset cursor after `entry`, newest first: "<time>~<account>". */
export const rebloggersCursor = ({ reblogger, rebloggedAt }: Reblogger): string => encodeAccountKeyCursor(new Date(rebloggedAt).toISOString(), reblogger.name);

/** A cursor back to its parts; null for anything else. */
export function parseRebloggersCursor(cursor: string): { rebloggedAt: string; account: string } | null {
  const parts = decodeAccountKeyCursor(cursor, ISO_TIME_KEY);
  return parts && { rebloggedAt: parts.key, account: parts.account };
}

export const rebloggersQuerySchema = contentTargetSchema.extend({ cursor: z.string().max(80).nullable().default(null) });
export type RebloggersQuery = z.input<typeof rebloggersQuerySchema>;

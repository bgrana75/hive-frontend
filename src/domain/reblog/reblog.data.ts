import "server-only";

import {
  commitPage,
  finishRun,
  meteredHafsql,
  pauseBetweenPages,
  readStreamState,
  type MeteredQuery,
  type Tx,
} from "@/domain/ingest/ingest.data";
import { contentKey } from "@/domain/content/content";
import { emptyQueryStats, RETENTION_DAYS, type StreamResult } from "@/domain/ingest/ingest";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";

import {
  isOwnReblog,
  parseReblogOperation,
  planReblogChanges,
  REBLOG_INDEXED_IDS,
  REBLOG_RETENTION_DAYS,
  reblogKey,
  type ReblogOperation,
} from "./reblog";

/**
 * The reblog index (`reblog`): reblogs and their undos read from HafSQL by operation id, under both
 * ids hivemind reads (REBLOG_INDEXED_IDS), validated by `parseReblogOperation` and applied by
 * `planReblogChanges`. Each page, its changes and its cursor are written in one transaction. On a
 * chain pass the block source writes the same operations through `writeReblogPage`
 * (src/domain/ingest/chain-ingest.data.ts). Also: retention, and the SQL other feeds join.
 *
 * Volume (HafSQL, 24 h to 2026-12-24): ~1,430 reblog operations (835 under `follow`, 595 under
 * `reblog`), 1,270 stored by hivemind; a page of 500 costs ~15 ms on the node, ~0.24 s round trip.
 */

const REBLOG_PAGE_SIZE = 500;
/** Pages per run: the first run backfills a month (~90 pages); later runs read one page. */
const MAX_PAGES_PER_RUN = 40;
const HAFSQL_TIMEOUT_MS = 30_000;

interface HafsqlCustomJsonRow {
  id: string;
  timestamp: Date;
  required_posting_auths: unknown;
  json: string;
}

/**
 * Plans and applies a page of parsed operations against the reblogs stored now, and marks the
 * interest profiles of the accounts that reblogged for a rebuild (only rows that exist: a profile is
 * created on its owner's first For-you visit). Call inside a transaction. Returns rows written.
 */
export async function writeReblogPage(tx: Tx, operations: readonly ReblogOperation[]): Promise<number> {
  const keys = new Map(operations.map(({ account, author, permlink }) => [reblogKey(account, author, permlink), { account, author, permlink }]));
  if (keys.size === 0) return 0;
  const stored = await tx.reblog.findMany({ where: { OR: [...keys.values()] }, select: { account: true, author: true, permlink: true } });
  const { inserts, deletes } = planReblogChanges(operations, new Set(stored.map(({ account, author, permlink }) => reblogKey(account, author, permlink))));
  let written = 0;
  if (deletes.length > 0) written += (await tx.reblog.deleteMany({ where: { OR: deletes } })).count;
  if (inserts.length > 0) {
    written += (await tx.reblog.createMany({ data: inserts.map(({ opId, ...reblog }) => ({ ...reblog, opId: BigInt(opId) })), skipDuplicates: true })).count;
  }
  // One's own reblog (a post put on one's blog) is no interest signal (interest-profile.data.ts).
  const accounts = [...new Set([...inserts, ...deletes].filter((reblog) => !isOwnReblog(reblog)).map(({ account }) => account))];
  if (accounts.length > 0) await tx.interestProfile.updateMany({ where: { account: { in: accounts } }, data: { dirtyAt: new Date() } });
  return written;
}

/** Where the first run starts: the first operation of RETENTION_DAYS ago, so every mirrored post's count is complete. */
async function backfillStart(query: MeteredQuery): Promise<string> {
  const [start] = await query<{ id: string }>(
    `SELECT (hafsql.id_from_timestamp((now() AT TIME ZONE 'utc') - make_interval(days => $1), true) - 1)::text AS id`,
    [RETENTION_DAYS],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
  return start.id;
}

/**
 * Reads reblog operations after the stored cursor and applies them, page by page. The text filter
 * (`"reblog"` anywhere in the json) only drops follows early; the parser decides.
 */
export async function ingestReblogs(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("reblogs");

  let stored = state.cursor;
  let cursor = stored ?? (await backfillStart(query));
  let read = 0;
  let valid = 0;
  let written = 0;
  let caughtUp = false;
  for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
    const rows: HafsqlCustomJsonRow[] = await query<HafsqlCustomJsonRow>(
      `SELECT id, timestamp, required_posting_auths, json
       FROM hafsql.operation_custom_json_view
       WHERE custom_id = ANY($1::text[]) AND json LIKE '%"reblog"%' AND id > $2::bigint
       ORDER BY id LIMIT $3`,
      [REBLOG_INDEXED_IDS, cursor, REBLOG_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    const operations = rows
      .map((row) => parseReblogOperation({ id: row.id, timestamp: row.timestamp, requiredPostingAuths: row.required_posting_auths, json: row.json }))
      .filter((operation) => operation !== null);
    const next: string = rows.length > 0 ? rows[rows.length - 1].id : cursor;
    if (next !== stored) {
      written += await commitPage("reblogs", stored, next, (tx) => writeReblogPage(tx, operations));
      stored = next;
    }
    cursor = next;
    read += rows.length;
    valid += operations.length;
    if (rows.length < REBLOG_PAGE_SIZE) {
      caughtUp = true;
      break;
    }
    await pauseBetweenPages();
  }
  await finishRun("reblogs", { completed: caughtUp, count: written, durationMs: Math.round(performance.now() - started) });
  return { stream: "reblogs", read, written, details: { ignored: read - valid }, hafsql: stats };
}

/** Deletes reblogs older than REBLOG_RETENTION_DAYS; returns how many (the full pass's retention stream). */
export async function pruneReblogs(now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - REBLOG_RETENTION_DAYS * 86_400_000);
  const { count } = await getDb().reblog.deleteMany({ where: { rebloggedAt: { lt: before } } });
  return count;
}

// ---------------------------------------------------------------------------------------------
// SQL other DALs join (feeds, cards, the interest profile)

/**
 * Over a reblog row `r`: it is a share by someone else, not the author's own reblog (which only puts
 * the post on the author's blog, `isOwnReblog`). The count, who reblogged and the interest profile
 * read only these.
 */
export const SHARED_BY_OTHERS = Prisma.sql`r.account <> r.author`;

/**
 * A post's reblog count as a column over `c` (a mirrored post): by the (author, permlink) index; the
 * author's own reblog is not counted. Complete for mirrored posts: the index keeps every reblog of the
 * mirror's 30 days (backfilled that far), and a reblog never predates its post.
 */
export const REBLOG_COUNT_COLUMN = Prisma.sql`(SELECT count(*) FROM reblog r WHERE r.author = c.author AND r.permlink = c.permlink AND ${SHARED_BY_OTHERS})::int`;

/**
 * Reblog counts of posts read from the chain (not mirrored), by key, counted as REBLOG_COUNT_COLUMN
 * counts a mirrored one; a key with no reblog in our index is absent (the card shows 0). The index
 * keeps 180 days, so a post older than that may count fewer than it had.
 */
export async function reblogCounts(keys: readonly { author: string; permlink: string }[]): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const rows = await getDb().$queryRaw<{ author: string; permlink: string; count: number }[]>`
    SELECT r.author, r.permlink, count(*)::int AS count
    FROM unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
    JOIN reblog r ON r.author = k.author AND r.permlink = k.permlink
    WHERE ${SHARED_BY_OTHERS}
    GROUP BY r.author, r.permlink`;
  return new Map(rows.map((row) => [contentKey(row.author, row.permlink), row.count]));
}

/**
 * Over a mirrored post `c`: it is on its author's blog, as hivemind's blog has it
 * (`bridge.get_account_posts` sort `blog`): a post outside communities always; a community post only
 * when its author reblogged it (`showOnBlog` when posting here, or a reblog on any front-end).
 */
export const ON_AUTHORS_BLOG = Prisma.sql`(c.community IS NULL OR EXISTS (
  SELECT 1 FROM reblog o WHERE o.account = c.author AND o.author = c.author AND o.permlink = c.permlink))`;

/**
 * Feed entries `(id, at, by)` for posts reblogged by `accounts`: the mirrored post's id, when it was
 * reblogged, and by whom; posts by `excludedAuthors` (the viewer's mutes, the profile owner) are left
 * out. For `entriesPage` (src/domain/post/post.data.ts), which applies the public-post rule.
 */
export function reblogEntries(accounts: readonly string[], excludedAuthors: readonly string[]): Prisma.Sql {
  return Prisma.sql`SELECT c.id, r.reblogged_at AS at, r.account AS by
    FROM reblog r JOIN content c ON c.author = r.author AND c.permlink = r.permlink
    WHERE r.account = ANY(${[...accounts]}::text[]) AND c.kind = 'POST' AND NOT (c.author = ANY(${[...excludedAuthors]}::text[]))`;
}

/** The author's newest custom_json operations read to find the own reblog of a post just published. */
const OWN_REBLOG_LOOKBACK = 20;

/**
 * Indexes `author`'s own reblog of `permlink` right after the post is on HafSQL (`syncPublishedPost`),
 * so the author's Blog view has the community post at once rather than after the next light pass. A
 * post shown on the blog carries the reblog in its own transaction, so HafSQL has both together. One
 * keyed read (the author's newest custom_json operations, by the account-operations index); the
 * operations go through the ingest's own parser and writer (`writeReblogPage`), never the browser's
 * word, and the stream's cursor is left alone (it reads the same operation again later; a no-op).
 * Returns whether the reblog was found.
 */
export async function indexOwnReblog(author: string, permlink: string): Promise<boolean> {
  const rows = await hafsql.query<HafsqlCustomJsonRow>(
    `WITH page AS MATERIALIZED (
       SELECT ao.operation_id FROM hafd.account_operations ao
       WHERE ao.account_id = (SELECT id FROM hafd.accounts WHERE name = $1) AND ao.op_type_id = 18
       ORDER BY ao.account_op_seq_no DESC LIMIT $3)
     SELECT v.id::text AS id, v.timestamp, v.required_posting_auths, v.json
     FROM page p JOIN hafsql.operation_custom_json_view v ON v.id = p.operation_id
     WHERE v.custom_id = ANY($2::text[]) AND v.json LIKE '%"reblog"%'
     ORDER BY v.id`,
    [author, REBLOG_INDEXED_IDS, OWN_REBLOG_LOOKBACK],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
  const operations = rows
    .map((row) => parseReblogOperation({ id: row.id, timestamp: row.timestamp, requiredPostingAuths: row.required_posting_auths, json: row.json }))
    .filter((operation): operation is ReblogOperation => operation !== null && operation.account === author && isOwnReblog(operation) && operation.permlink === permlink);
  const latest = operations.at(-1);
  if (latest === undefined || latest.undo) return false;
  await getDb().$transaction((tx) => writeReblogPage(tx, [latest]));
  return true;
}

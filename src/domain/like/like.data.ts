import "server-only";

import { commentCreatedAt } from "@/domain/content/content.data";
import { contentKey } from "@/domain/content/content";
import {
  commitPage,
  finishRun,
  meteredHafsql,
  pauseBetweenPages,
  readStreamState,
  type MeteredQuery,
  type Tx,
} from "@/domain/ingest/ingest.data";
import { BACKFILL_DAYS, emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { getDb } from "@/server/db";

import {
  LIKE_CUSTOM_ID,
  likeKey,
  parseLikeOperation,
  pendingSettledBy,
  planLikeChanges,
  type LikeChanges,
  type LikeOperation,
} from "./like";

/**
 * The likes index (docs/LIKES_SPEC.md §4): `like` custom_json operations read from HafSQL by
 * operation id, validated by `parseLikeOperation` and applied by `planLikeChanges`. Each page,
 * its like changes, its count changes and its cursor are written in one transaction.
 */

const LIKE_PAGE_SIZE = 500;
const HAFSQL_TIMEOUT_MS = 30_000;

interface HafsqlCustomJsonRow {
  id: string;
  timestamp: Date;
  required_posting_auths: unknown;
  json: string;
}

/** Applies one page's planned changes. Runs inside the page transaction. Returns rows written. */
async function applyLikeChanges(tx: Tx, { inserts, deletes, countDeltas }: LikeChanges) {
  let written = 0;
  if (deletes.length > 0) {
    const { count } = await tx.like.deleteMany({ where: { OR: deletes } });
    written += count;
  }
  if (inserts.length > 0) {
    const { count } = await tx.like.createMany({
      data: inserts.map(({ opId, ...like }) => ({ ...like, opId: BigInt(opId) })),
    });
    written += count;
  }
  if (countDeltas.size > 0) {
    const deltas = JSON.stringify([...countDeltas.values()]);
    await tx.$executeRaw`
      INSERT INTO like_count AS t (author, permlink, count)
      SELECT r.author, r.permlink, r.delta
      FROM jsonb_to_recordset(${deltas}::jsonb) AS r(author text, permlink text, delta integer)
      ON CONFLICT (author, permlink) DO UPDATE SET count = t.count + EXCLUDED.count`;
    await tx.$executeRaw`
      DELETE FROM like_count t
      USING jsonb_to_recordset(${deltas}::jsonb) AS r(author text, permlink text, delta integer)
      WHERE t.author = r.author AND t.permlink = r.permlink AND t.count <= 0`;
  }
  return written;
}

/**
 * Plans and applies a page of parsed operations against the likes stored now, and settles the
 * pending likes (our own broadcasts) the page confirms: same key, so the like is counted once, by
 * the index, and the pending row only ever adjusted its owner's view. Call inside a transaction.
 */
export async function writeLikePage(
  tx: Tx,
  operations: readonly LikeOperation[],
  targetCreatedAt: ReadonlyMap<string, Date>,
): Promise<number> {
  const keys = new Map(
    operations.map(({ account, author, permlink }) => [
      likeKey(account, author, permlink),
      { account, author, permlink },
    ]),
  );
  if (keys.size === 0) return 0;
  const [stored, pending] = await Promise.all([
    tx.like.findMany({ where: { OR: [...keys.values()] }, select: { account: true, author: true, permlink: true } }),
    tx.pendingLike.findMany({ where: { OR: [...keys.values()] } }),
  ]);
  const current = new Set(stored.map(({ account, author, permlink }) => likeKey(account, author, permlink)));
  let written = await applyLikeChanges(tx, planLikeChanges(operations, targetCreatedAt, current));

  const settled = pendingSettledBy(
    pending.flatMap((row) => (row.action === "like" || row.action === "unlike" ? [{ ...row, action: row.action }] : [])),
    operations,
  );
  if (settled.length > 0) {
    const { count } = await tx.pendingLike.deleteMany({
      where: { OR: settled.map(({ account, author, permlink }) => ({ account, author, permlink })) },
    });
    written += count;
  }
  return written;
}

/** Deletes pending likes that no ingest pass confirmed in time: they never reached the chain. */
export async function expirePendingLikes(now = new Date()): Promise<number> {
  const { count } = await getDb().pendingLike.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}

/** Where the first run starts: the first operation of BACKFILL_DAYS ago. */
async function backfillStart(query: MeteredQuery): Promise<string> {
  const [start] = await query<{ id: string }>(
    `SELECT (hafsql.id_from_timestamp((now() AT TIME ZONE 'utc') - make_interval(days => $1), true) - 1)::text AS id`,
    [BACKFILL_DAYS],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
  return start.id;
}

/** Reads `like` operations after the stored cursor and applies them, page by page. */
export async function ingestLikes(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("likes");

  let stored = state.cursor;
  let cursor = stored ?? (await backfillStart(query));

  let read = 0;
  let valid = 0;
  let written = 0;
  for (;;) {
    const rows: HafsqlCustomJsonRow[] = await query<HafsqlCustomJsonRow>(
      `SELECT id, timestamp, required_posting_auths, json
       FROM hafsql.operation_custom_json_view
       WHERE custom_id = $1 AND id > $2::bigint
       ORDER BY id LIMIT $3`,
      [LIKE_CUSTOM_ID, cursor, LIKE_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    const operations = rows
      .map((row) =>
        parseLikeOperation({
          id: row.id,
          timestamp: row.timestamp,
          requiredPostingAuths: row.required_posting_auths,
          json: row.json,
        }),
      )
      .filter((operation) => operation !== null);
    const targets = new Map(
      operations.map(({ author, permlink }) => [contentKey(author, permlink), { author, permlink }]),
    );
    const targetCreatedAt =
      targets.size > 0 ? await commentCreatedAt(query, [...targets.values()]) : new Map<string, Date>();

    const next: string = rows.length > 0 ? rows[rows.length - 1].id : cursor;
    if (next !== stored) {
      written += await commitPage("likes", stored, next, (tx) =>
        writeLikePage(tx, operations, targetCreatedAt),
      );
      stored = next;
    }
    cursor = next;
    read += rows.length;
    valid += operations.length;
    if (rows.length < LIKE_PAGE_SIZE) break;
    await pauseBetweenPages();
  }

  const expired = await expirePendingLikes();
  written += expired;
  const durationMs = Math.round(performance.now() - started);
  await finishRun("likes", { completed: true, count: written, durationMs });
  return {
    stream: "likes",
    read,
    written,
    details: { ignored: read - valid, pendingExpired: expired },
    hafsql: stats,
  };
}

/**
 * The likes stream while the ingest reads the chain (docs/INGEST.md §9): the like operations come
 * with the blocks (`ingestChainBlocks`), so this only expires pending likes. The HafSQL cursor
 * stays where it was; back on HafSQL it re-reads those operations, which changes nothing
 * (`planLikeChanges`: the latest operation wins, repeats change nothing).
 */
export async function expirePendingLikesOnly(): Promise<StreamResult> {
  const started = performance.now();
  const expired = await expirePendingLikes();
  await finishRun("likes", { completed: false, count: expired, durationMs: Math.round(performance.now() - started) });
  return { stream: "likes", read: 0, written: expired, details: { pendingExpired: expired }, hafsql: emptyQueryStats() };
}

// ---------------------------------------------------------------------------------------------
// Reads for pages

/**
 * Displayed like counts (all likes, as `like_count` keeps them) for the given Hive comments, keyed
 * with `contentKey`; a key without likes is absent. One query by the table's primary key.
 */
export async function likeCounts(keys: readonly { author: string; permlink: string }[]): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const rows = await getDb().$queryRaw<{ author: string; permlink: string; count: number }[]>`
    SELECT l.author, l.permlink, l.count
    FROM unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[])
      AS k(author, permlink)
    JOIN like_count l ON l.author = k.author AND l.permlink = k.permlink`;
  return new Map(rows.map((row) => [contentKey(row.author, row.permlink), row.count]));
}

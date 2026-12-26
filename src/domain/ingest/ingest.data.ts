import "server-only";

import type { QueryResultRow } from "pg";

import type { Prisma } from "@/generated/prisma/client";
import { getDb, isDbConfigured } from "@/server/db";
import { hafsql, type QueryOptions } from "@/server/hafsql";

import { BACKFILL_DAYS, isRenumbered, PAGE_PAUSE_MS, recordCalls, REANCHOR_OVERLAP_MS, type IngestStream, type QueryStats } from "./ingest";

/**
 * Ingest bookkeeping shared by every stream: the cursor table, metered HafSQL access, the pause
 * between pages, and closing connections at the end of a pass. The streams themselves live with
 * their entity (`content.data.ts`, `like.data.ts`, `community.data.ts`).
 */

export type Tx = Prisma.TransactionClient;

/** Interactive transactions write a page of up to a few hundred rows; the default 5 s is tight. */
const TX_OPTIONS = { maxWait: 10_000, timeout: 120_000 } as const;

/** Another ingest pass moved the cursor while this one was writing. This page is rolled back. */
export class IngestConflictError extends Error {
  constructor(stream: IngestStream) {
    super(`Another ingest pass advanced the "${stream}" cursor; this page was rolled back.`);
    this.name = "IngestConflictError";
  }
}

export interface StreamState {
  cursor: string | null;
  completedAt: Date | null;
}

/** The stream's state row, created empty on first use. */
export async function readStreamState(stream: IngestStream): Promise<StreamState> {
  const row = await getDb().ingestState.upsert({
    where: { stream },
    create: { stream },
    update: {},
    select: { cursor: true, completedAt: true },
  });
  return row;
}

/**
 * Writes one page and moves the cursor from `expected` to `next` in the same transaction. If the
 * cursor is no longer `expected` (a concurrent pass), nothing is written.
 */
export async function commitPage<T>(
  stream: IngestStream,
  expected: string | null,
  next: string | null,
  write: (tx: Tx) => Promise<T>,
): Promise<T> {
  return getDb().$transaction(async (tx) => {
    const moved = await tx.$executeRaw`
      UPDATE ingest_state SET cursor = ${next}, updated_at = now()
      WHERE stream = ${stream} AND cursor IS NOT DISTINCT FROM ${expected}`;
    if (moved !== 1) throw new IngestConflictError(stream);
    return write(tx);
  }, TX_OPTIONS);
}

/** Runs `write` in one transaction, for streams without a cursor (refresh). */
export async function inTransaction<T>(write: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().$transaction(write, TX_OPTIONS);
}

/** Records the end of a run: its count and duration, and `completedAt` when it caught up. */
export async function finishRun(
  stream: IngestStream,
  { completed, count, durationMs }: { completed: boolean; count: number; durationMs: number },
): Promise<void> {
  const data = {
    lastCount: count,
    lastDurationMs: durationMs,
    ...(completed ? { completedAt: new Date() } : {}),
  };
  await getDb().ingestState.upsert({ where: { stream }, create: { stream, ...data }, update: data });
}

/** A column written in bulk: its name in our table and its Postgres type. */
export interface BulkColumn {
  name: string;
  type: string;
}

export interface BulkWrite {
  /** Our table. A constant from the calling data file, never user input. */
  table: string;
  /** Every column the rows carry, keys included. */
  columns: readonly BulkColumn[];
  /** The key columns: the conflict target of an upsert, the match of an update. */
  key: readonly string[];
  /** A timestamp column set to now() whenever a row really changes. */
  touch?: string;
}

/** Rows as one JSON parameter. Bigints become decimal text, Dates ISO strings. */
const toJsonParameter = (rows: readonly object[]) =>
  JSON.stringify(rows, (_, value: unknown) => (typeof value === "bigint" ? value.toString() : value));

const recordset = (columns: readonly BulkColumn[]) =>
  `jsonb_to_recordset($1::jsonb) AS r(${columns.map(({ name, type }) => `${name} ${type}`).join(", ")})`;

/** SET list and "has anything changed" test for the non-key columns, reading new values from `source`. */
function changeClauses({ columns, key, touch }: BulkWrite, source: string) {
  const changed = columns.map(({ name }) => name).filter((name) => !key.includes(name));
  const set = changed.map((name) => `${name} = ${source}.${name}`);
  if (touch) set.push(`${touch} = now()`);
  const current = changed.map((name) => `t.${name}`).join(", ");
  const incoming = changed.map((name) => `${source}.${name}`).join(", ");
  return { set: set.join(", "), differs: `(${current}) IS DISTINCT FROM (${incoming})` };
}

/**
 * Inserts rows, or updates the existing row with the same key when any column differs. A row that
 * is already identical is not touched, so writing the same rows twice changes nothing. One
 * statement and one parameter whatever the row count. Returns the rows inserted or changed.
 */
export async function bulkUpsert(tx: Tx, spec: BulkWrite, rows: readonly object[]): Promise<number> {
  if (rows.length === 0) return 0;
  const names = spec.columns.map(({ name }) => name);
  const { set, differs } = changeClauses(spec, "EXCLUDED");
  const sql = `
    INSERT INTO ${spec.table} AS t (${names.join(", ")})
    SELECT ${names.map((name) => `r.${name}`).join(", ")} FROM ${recordset(spec.columns)}
    ON CONFLICT (${spec.key.join(", ")}) DO UPDATE SET ${set}
    WHERE ${differs}`;
  return tx.$executeRawUnsafe(sql, toJsonParameter(rows));
}

/** Updates existing rows matched on the key when any column differs. Returns the rows changed. */
export async function bulkUpdate(tx: Tx, spec: BulkWrite, rows: readonly object[]): Promise<number> {
  if (rows.length === 0) return 0;
  const { set, differs } = changeClauses(spec, "r");
  const match = spec.key.map((name) => `t.${name} = r.${name}`).join(" AND ");
  const sql = `
    UPDATE ${spec.table} AS t SET ${set}
    FROM ${recordset(spec.columns)}
    WHERE ${match} AND ${differs}`;
  return tx.$executeRawUnsafe(sql, toJsonParameter(rows));
}

export type MeteredQuery =<Row extends QueryResultRow>(
  sql: string,
  params?: readonly unknown[],
  options?: QueryOptions,
) => Promise<Row[]>;

/** `hafsql.query` that adds each query's time to `stats`. */
export function meteredHafsql(stats: QueryStats): MeteredQuery {
  return async (sql, params, options) => {
    const start = performance.now();
    try {
      return await hafsql.query(sql, params, options);
    } finally {
      recordCalls(stats, 1, performance.now() - start);
    }
  };
}

const BACKFILL_START_TIMEOUT_MS = 30_000;

/** Just before the first comment created after `since`, by the (created) index; the max id when there is none. */
export async function commentsCursorAt(query: MeteredQuery, since: Date): Promise<string> {
  const [first] = await query<{ id: number }>(
    "SELECT id FROM hafsql.comments_table WHERE created > $1 ORDER BY created LIMIT 1",
    [since.toISOString()],
    { timeoutMs: BACKFILL_START_TIMEOUT_MS },
  );
  if (first) return String(first.id - 1);
  return String((await commentsMaxId(query)) ?? 0);
}

/** comments_table's highest id (its primary key), or null for an empty table. */
export async function commentsMaxId(query: MeteredQuery): Promise<number | null> {
  const [last] = await query<{ id: number | null }>("SELECT max(id) AS id FROM hafsql.comments_table", [], {
    timeoutMs: BACKFILL_START_TIMEOUT_MS,
  });
  return last?.id ?? null;
}

/**
 * Where a comments_table stream (content, replies) starts on its first run: just before the first
 * comment of BACKFILL_DAYS ago.
 */
export const commentsBackfillStart = (query: MeteredQuery): Promise<string> =>
  commentsCursorAt(query, new Date(Date.now() - BACKFILL_DAYS * 86_400_000));

/**
 * For a comments_table stream whose page came back empty: when the table's ids were renumbered
 * (its max id is below the cursor, `isRenumbered`), the cursor to continue from, found by time:
 * `lastRowAt` (when the stream's last stored row was created) minus REANCHOR_OVERLAP_MS. Null when
 * the ids are fine. One primary-key query, plus one by the (created) index when renumbered.
 */
export async function reanchorIfRenumbered(
  query: MeteredQuery,
  cursor: string,
  lastRowAt: () => Promise<Date | null>,
): Promise<{ cursor: string; maxId: number } | null> {
  const maxId = await commentsMaxId(query);
  if (!isRenumbered(cursor, maxId) || maxId === null) return null;
  const at = (await lastRowAt()) ?? new Date(Date.now() - BACKFILL_DAYS * 86_400_000);
  return { cursor: await commentsCursorAt(query, new Date(at.getTime() - REANCHOR_OVERLAP_MS)), maxId };
}

/** The pause between HafSQL pages. */
export const pauseBetweenPages = () =>
  new Promise<void>((resolve) => setTimeout(resolve, PAGE_PAUSE_MS));

/** Closes the HafSQL pool and the Prisma client, so a one-shot pass can exit. */
export async function closeIngestConnections(): Promise<void> {
  await Promise.allSettled([hafsql.end(), isDbConfigured() ? getDb().$disconnect() : undefined]);
}

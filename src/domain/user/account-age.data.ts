import "server-only";

import { z } from "zod";

import { emptyQueryStats, recordCalls, type StreamResult } from "@/domain/ingest/ingest";
import { bulkUpsert, finishRun, inTransaction, meteredHafsql, type BulkWrite } from "@/domain/ingest/ingest.data";
import { HOT_WINDOW_DAYS } from "@/domain/post/post";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hiveRpc } from "@/server/hive-rpc";
import { chainTimeSchema } from "@/lib/hive-time";

import { ACCOUNT_AGE_INGEST, toAccountAgeRows } from "./account-age";

/**
 * The `account-ages` ingest stream (docs/INGEST.md): stores when each author of mirrored content, and
 * each account that recently liked or read a post (the counted-reader rule), created their Hive account, once (it never changes). Each pass takes the authors of mirrored
 * posts and snaps that have no row yet, newest content first (a newcomer's first post gets its row
 * in the same light pass), at most ACCOUNT_AGE_INGEST.maxPerPass. The same query fills a fresh
 * table: no separate backfill. Two readers, one mapper (`toAccountAgeRows`) and one writer:
 * - HafSQL passes: hivemind's `hive_accounts.created_at` by its unique name index;
 * - chain passes: `condenser_api.get_accounts` `created`.
 */

const HAFSQL_TIMEOUT_MS = 30_000;
const RPC_OPTIONS = { timeoutMs: 10_000 } as const;

const ACCOUNT_AGE_WRITE: BulkWrite = {
  table: "account_age",
  key: ["account"],
  columns: [
    { name: "account", type: "text" },
    { name: "created_at", type: "timestamptz" },
  ],
};

type Reader = (names: readonly string[]) => Promise<Map<string, Date>>;

/**
 * The accounts the counted-reader rule judges (COUNTED_READER, src/domain/feed/feed.ts): whoever liked
 * a post of the last HOT_WINDOW_DAYS (`like` by `(author, permlink)` from the window's `content`; likes
 * are open custom_json, so the liker may never visit us) or left a reading event in that window
 * (`reading_event (created_at)`), as a one-column SQL set (`account`). Bounded by the window, which is
 * where the rule applies (Hot's candidates, the `read-stats` rebuild). Shared with the `reputations`
 * stream (author-reputation.data.ts).
 */
export function recentActorsSql(since: Date): Prisma.Sql {
  return Prisma.sql`SELECT k.account FROM content c
      JOIN "like" k ON k.author = c.author AND k.permlink = c.permlink
      WHERE c.created_at > ${since}
    UNION
    SELECT e.account FROM reading_event e WHERE e.created_at > ${since}`;
}

/**
 * Accounts without a stored creation time: authors of mirrored content, those with the newest content
 * first, then the window's likers and readers (`recentActorsSql`), whose age the counted-reader rule reads.
 */
async function authorsWithoutAge(limit: number, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const rows = await getDb().$queryRaw<{ author: string }[]>`
    SELECT author FROM (
      SELECT c.author, max(c.created_at) AS newest FROM content c
      WHERE NOT EXISTS (SELECT 1 FROM account_age a WHERE a.account = c.author)
      GROUP BY c.author
      UNION ALL
      SELECT r.account, NULL FROM (${recentActorsSql(since)}) r
      WHERE NOT EXISTS (SELECT 1 FROM account_age a WHERE a.account = r.account)
        AND NOT EXISTS (SELECT 1 FROM content c WHERE c.author = r.account)
    ) due
    ORDER BY newest DESC NULLS LAST
    LIMIT ${limit}`;
  return rows.map(({ author }) => author);
}

async function storeAccountAges(stream: "account-ages", read: Reader, stats: StreamResult["hafsql"], batch: number): Promise<StreamResult> {
  const started = performance.now();
  const names = await authorsWithoutAge(ACCOUNT_AGE_INGEST.maxPerPass, new Date());
  let written = 0;
  let found = 0;
  for (let start = 0; start < names.length; start += batch) {
    const asked = names.slice(start, start + batch);
    const rows = toAccountAgeRows(asked, await read(asked));
    found += rows.length;
    written += await inTransaction((tx) => bulkUpsert(tx, ACCOUNT_AGE_WRITE, rows));
  }
  await finishRun(stream, { completed: names.length < ACCOUNT_AGE_INGEST.maxPerPass, count: written, durationMs: Math.round(performance.now() - started) });
  return { stream, read: names.length, written, details: { notFound: names.length - found }, hafsql: stats };
}

/** HafSQL passes: hivemind's account rows by name (zone-less UTC, read as UTC by the gateway). */
export async function ingestAccountAges(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const read: Reader = async (names) => {
    const rows = await query<{ name: string; created_at: Date }>(
      `SELECT name, created_at FROM hivemind_app.hive_accounts WHERE name = ANY($1::text[])`,
      [names],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    return new Map(rows.map((row) => [row.name, row.created_at]));
  };
  return storeAccountAges("account-ages", read, stats, ACCOUNT_AGE_INGEST.hafsqlBatch);
}

const accountsSchema = z.array(z.object({ name: z.string(), created: chainTimeSchema }));

/** Chain passes: the same rows from Hive API nodes. The call count goes in `details.rpcCalls`. */
export async function ingestAccountAgesFromChain(): Promise<StreamResult> {
  const rpc = emptyQueryStats();
  const read: Reader = async (names) => {
    const start = performance.now();
    try {
      const accounts = await hiveRpc.call("condenser_api.get_accounts", [names], accountsSchema, RPC_OPTIONS);
      return new Map(accounts.map((account) => [account.name, account.created]));
    } finally {
      recordCalls(rpc, 1, performance.now() - start);
    }
  };
  const result = await storeAccountAges("account-ages", read, emptyQueryStats(), ACCOUNT_AGE_INGEST.rpcBatch);
  return { ...result, details: { ...result.details, rpcCalls: rpc.queries } };
}

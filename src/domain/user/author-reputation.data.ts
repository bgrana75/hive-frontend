import "server-only";

import { z } from "zod";

import { emptyQueryStats, recordCalls, type StreamResult } from "@/domain/ingest/ingest";
import { bulkUpdate, finishRun, inTransaction, meteredHafsql, type BulkWrite } from "@/domain/ingest/ingest.data";
import { HOT_WINDOW_DAYS } from "@/domain/post/post";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hiveRpc } from "@/server/hive-rpc";

import { AUTHOR_REPUTATION_INGEST, toReputationRows } from "./account-age";
import { recentActorsSql } from "./account-age.data";

/**
 * The `reputations` ingest stream (docs/INGEST.md): keeps `account_age.reputation` current for the
 * authors of posts in the candidate window (HOT_WINDOW_DAYS) and of the window's likers and readers, those never read or read more than
 * AUTHOR_REPUTATION_INGEST.maxAgeHours ago first, at most `maxPerPass` per pass (about 2,000 authors
 * a week on 2026-12-25: one or two passes a day do any work). For you's spam floor reads it
 * (CONTENT_FLOOR.minReputation) and post cards show it next to the author's name
 * (`AUTHOR_REPUTATION_COLUMN`, `storedReputations`); nothing ranks by it. Rows only for authors `account-ages` already
 * stored. Two readers, one mapper and one writer:
 * - HafSQL passes: hivemind's `hive_accounts_view.reputation` by name (~0.4–0.7 s per 1,000);
 * - chain passes: `condenser_api.get_accounts` `reputation`.
 */

/**
 * Over a content row `c`: the author's stored raw reputation (null when not stored yet), one lookup
 * by `account_age`'s primary key inside the feed's own query. Display only (the card's number, by
 * `reputationScore`); no feed rule reads it.
 */
export const AUTHOR_REPUTATION_COLUMN = Prisma.sql`(SELECT a.reputation FROM account_age a WHERE a.account = c.author)`;

/** The stored raw reputations of `names` (one query; names with none are absent): rows read from the chain. */
export async function storedReputations(names: readonly string[]): Promise<Map<string, bigint>> {
  if (names.length === 0) return new Map();
  const rows = await getDb().accountAge.findMany({
    where: { account: { in: [...new Set(names)] }, reputation: { not: null } },
    select: { account: true, reputation: true },
  });
  return new Map(rows.flatMap(({ account, reputation }) => (reputation === null ? [] : [[account, reputation] as const])));
}

const HAFSQL_TIMEOUT_MS = 30_000;
const RPC_OPTIONS = { timeoutMs: 10_000 } as const;

const REPUTATION_WRITE: BulkWrite = {
  table: "account_age",
  key: ["account"],
  columns: [
    { name: "account", type: "text" },
    { name: "reputation", type: "bigint" },
    { name: "reputation_at", type: "timestamptz" },
  ],
};

type Reader = (names: readonly string[]) => Promise<Map<string, string>>;

/**
 * Authors of the window's posts, and the window's likers and readers (`recentActorsSql`: the
 * counted-reader rule reads their reputation, COUNTED_READER in src/domain/feed/feed.ts), whose
 * reputation is missing or stale, the stalest first.
 */
async function authorsDue(now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const staleBefore = new Date(now.getTime() - AUTHOR_REPUTATION_INGEST.maxAgeHours * 3_600_000);
  const rows = await getDb().$queryRaw<{ account: string }[]>`
    SELECT a.account FROM account_age a
    WHERE (a.reputation_at IS NULL OR a.reputation_at < ${staleBefore})
      AND (EXISTS (SELECT 1 FROM content c WHERE c.author = a.account AND c.kind = 'POST' AND c.created_at > ${since})
        OR a.account IN (${recentActorsSql(since)}))
    ORDER BY a.reputation_at NULLS FIRST
    LIMIT ${AUTHOR_REPUTATION_INGEST.maxPerPass}`;
  return rows.map(({ account }) => account);
}

async function storeReputations(read: Reader, stats: StreamResult["hafsql"], batch: number, now: Date): Promise<StreamResult> {
  const started = performance.now();
  const names = await authorsDue(now);
  let written = 0;
  for (let start = 0; start < names.length; start += batch) {
    const asked = names.slice(start, start + batch);
    const rows = toReputationRows(asked, await read(asked), now);
    written += await inTransaction((tx) => bulkUpdate(tx, REPUTATION_WRITE, rows));
  }
  await finishRun("reputations", { completed: names.length < AUTHOR_REPUTATION_INGEST.maxPerPass, count: written, durationMs: Math.round(performance.now() - started) });
  return { stream: "reputations", read: names.length, written, hafsql: stats };
}

/** HafSQL passes. */
export async function ingestAuthorReputations(now: Date = new Date()): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const read: Reader = async (names) => {
    const rows = await query<{ name: string; reputation: string }>(
      `SELECT name, reputation::text AS reputation FROM hivemind_app.hive_accounts_view WHERE name = ANY($1::text[])`,
      [names],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    return new Map(rows.map((row) => [row.name, row.reputation]));
  };
  return storeReputations(read, stats, AUTHOR_REPUTATION_INGEST.hafsqlBatch, now);
}

const accountsSchema = z.array(z.object({ name: z.string(), reputation: z.union([z.string(), z.number()]) }));

/** Chain passes: the same rows from Hive API nodes. */
export async function ingestAuthorReputationsFromChain(now: Date = new Date()): Promise<StreamResult> {
  const rpc = emptyQueryStats();
  const read: Reader = async (names) => {
    const start = performance.now();
    try {
      const accounts = await hiveRpc.call("condenser_api.get_accounts", [names], accountsSchema, RPC_OPTIONS);
      return new Map(accounts.map((account) => [account.name, String(account.reputation)]));
    } finally {
      recordCalls(rpc, 1, performance.now() - start);
    }
  };
  const result = await storeReputations(read, emptyQueryStats(), AUTHOR_REPUTATION_INGEST.rpcBatch, now);
  return { ...result, details: { rpcCalls: rpc.queries } };
}

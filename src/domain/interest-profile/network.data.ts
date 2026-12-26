import "server-only";

import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { finishRun, meteredHafsql, type MeteredQuery } from "@/domain/ingest/ingest.data";
import { HOT_WINDOW_DAYS } from "@/domain/post/post";
import { getDb } from "@/server/db";
import { createLogger } from "@/server/logger";

import { buildNetwork, NETWORK, parseStoredNetwork, type NetworkCandidate, type StoredNetwork } from "./network";

/**
 * The ingest's `network` stream (docs/RECOMMENDER.md "Network", docs/INGEST.md): refreshes, at most
 * once every NETWORK.maxAgeHours, the network of each active reader (a built profile, a change in
 * the last NETWORK.activeDays, personalisation on), at most NETWORK.readersPerPass per pass, never
 * refreshed or reset first. Four small indexed HafSQL reads per reader, each bounded by
 * NETWORK.timeoutMs (measured 2026-12-25: 1.2–2.0 s of wall time per reader, ~55 ms of it on the
 * server for the aggregate):
 * 1. the reader's follows, newest first, with each one's own following count
 *    (`hafsql.follows` by follower, `hive_accounts_info_view` by name);
 * 2. among the authors of the window's posts (our mirror, automated accounts left out), those
 *    followed by at least NETWORK.minOverlap of the voting follows (`hafsql.follows`, hivemind's
 *    `follows_pkey` (follower, following), one index-only scan per voting follow);
 * 3. those authors' follower counts (`hive_accounts_info_view` by name);
 * 4. the reader's mutes (`hafsql.mutes` by muter).
 * A failed read leaves the reader's stored network as it was (empty the first time) and waits a
 * full NETWORK.maxAgeHours like a success, so a reader whose reads time out costs one attempt a day.
 * Accounts with personalisation off have their network emptied. Separate from `profiles` so the
 * light profile rebuild (every 30 s) never waits on HafSQL. Request time reads only the stored row.
 */

const log = createLogger("network");

/** The HafSQL reads for one reader, given the window's authors. */
export async function readNetwork(query: MeteredQuery, reader: string, authors: readonly string[]): Promise<StoredNetwork> {
  const options = { timeoutMs: NETWORK.timeoutMs, maxAttempts: 1 };
  const follows = await query<{ name: string; following: number }>(
    `SELECT f.following_name AS name, i.following
     FROM hafsql.follows f JOIN hivemind_app.hive_accounts_info_view i ON i.name = f.following_name
     WHERE f.follower_name = $1::text
     ORDER BY f.block_num DESC LIMIT $2::int`,
    [reader, NETWORK.maxFollowsScanned],
    options,
  );
  const voters = follows.filter(({ following }) => following <= NETWORK.hubFollowing).slice(0, NETWORK.maxFollowsUsed).map(({ name }) => name);
  if (voters.length === 0 || authors.length === 0) return buildNetwork([], voters.length, () => true);
  const overlaps = await query<{ name: string; overlap: number }>(
    `SELECT following_name AS name, count(*)::int AS overlap
     FROM hafsql.follows
     WHERE follower_name = ANY($1::text[]) AND following_name = ANY($2::text[])
     GROUP BY following_name HAVING count(*) >= $3::int
     ORDER BY overlap DESC LIMIT $4::int`,
    [voters, authors, NETWORK.minOverlap, NETWORK.maxCandidates],
    options,
  );
  if (overlaps.length === 0) return buildNetwork([], voters.length, () => true);
  const [followers, mutes] = [
    await query<{ name: string; followers: number }>(
      `SELECT name, followers FROM hivemind_app.hive_accounts_info_view WHERE name = ANY($1::text[])`,
      [overlaps.map(({ name }) => name)],
      options,
    ),
    await query<{ name: string }>(`SELECT muted_name AS name FROM hafsql.mutes WHERE muter_name = $1::text LIMIT $2::int`, [reader, NETWORK.maxFollowsScanned], options),
  ];
  const followerCount = new Map(followers.map(({ name, followers: count }) => [name, count]));
  const excluded = new Set([reader, ...follows.map(({ name }) => name), ...mutes.map(({ name }) => name)]);
  const candidates: NetworkCandidate[] = overlaps.map(({ name, overlap }) => ({ name, overlap, followers: followerCount.get(name) ?? 0 }));
  return buildNetwork(candidates, voters.length, (name) => excluded.has(name));
}

/** Authors of the window's posts, automated accounts left out: the only names a network may hold. */
export async function networkAuthors(now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const rows = await getDb().$queryRaw<{ author: string }[]>`
    SELECT DISTINCT c.author FROM content c
    WHERE c.kind = 'POST' AND c.created_at > ${since}::timestamptz
      AND NOT EXISTS (SELECT 1 FROM automated_account a WHERE a.account = c.author)`;
  return rows.map(({ author }) => author);
}

/** Readers whose network is due, never refreshed first. */
async function readersDue(now: Date): Promise<string[]> {
  const staleBefore = new Date(now.getTime() - NETWORK.maxAgeHours * 3_600_000);
  const activeSince = new Date(now.getTime() - NETWORK.activeDays * 86_400_000);
  const rows = await getDb().$queryRaw<{ account: string }[]>`
    SELECT p.account FROM interest_profile p
    LEFT JOIN reading_preference r ON r.account = p.account
    WHERE r.personalise IS NOT FALSE
      AND p.computed_at IS NOT NULL
      AND p.dirty_at > ${activeSince}::timestamptz
      AND (p.network_at IS NULL OR p.network_at < ${staleBefore}::timestamptz)
    ORDER BY p.network_at NULLS FIRST, p.account
    LIMIT ${NETWORK.readersPerPass}::int`;
  return rows.map(({ account }) => account);
}

/** Empties the network of accounts that turned personalisation off. */
async function clearNetworksOfOptedOut(): Promise<number> {
  return getDb().$executeRaw`
    UPDATE interest_profile p SET network = '{}'::jsonb, network_at = NULL
    WHERE p.network <> '{}'::jsonb
      AND EXISTS (SELECT 1 FROM reading_preference r WHERE r.account = p.account AND NOT r.personalise)`;
}

/** The stored network of an account (empty when never refreshed), for the report. */
export async function readStoredNetwork(account: string): Promise<StoredNetwork> {
  const row = await getDb().interestProfile.findUnique({ where: { account }, select: { network: true } });
  return parseStoredNetwork(row?.network);
}

/** The account's network read now from HafSQL, not stored: the report's `--live-network`. */
export async function liveNetwork(account: string, now: Date = new Date()): Promise<StoredNetwork> {
  return readNetwork(meteredHafsql(emptyQueryStats()), account, await networkAuthors(now));
}

/** Marks the reader's network due (after a follow or unfollow), so the next full pass refreshes it. */
export async function markNetworkDue(account: string): Promise<void> {
  try {
    await getDb().interestProfile.updateMany({ where: { account }, data: { networkAt: null } });
  } catch (error) {
    log.info(`network not marked due: ${error instanceof Error ? error.name : "unknown"}`);
  }
}

export async function refreshNetworks(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const cleared = await clearNetworksOfOptedOut();
  const readers = await readersDue(now);
  const authors = readers.length > 0 ? await networkAuthors(now) : [];
  let written = 0;
  let failed = 0;
  for (const reader of readers) {
    const network = await readNetwork(query, reader, authors).catch((error: unknown) => {
      failed += 1;
      log.info(`a network read failed: ${error instanceof Error ? error.name : "unknown"}`);
      return null;
    });
    await getDb().interestProfile.updateMany({
      where: { account: reader },
      data: network ? { network: { ...network }, networkAt: now } : { networkAt: now },
    });
    if (network) written += 1;
  }
  await finishRun("network", { completed: readers.length < NETWORK.readersPerPass, count: written, durationMs: Math.round(performance.now() - started) });
  return { stream: "network", read: readers.length, written, details: { failed, cleared, authors: authors.length }, hafsql: stats };
}

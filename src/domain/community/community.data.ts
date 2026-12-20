import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import {
  bulkUpsert,
  commitPage,
  finishRun,
  meteredHafsql,
  pauseBetweenPages,
  readStreamState,
  type BulkWrite,
} from "@/domain/ingest/ingest.data";
import {
  COMMUNITY_SYNC_INTERVAL_HOURS,
  emptyQueryStats,
  type StreamResult,
} from "@/domain/ingest/ingest";
import { getDb } from "@/server/db";

import { POPULAR_COMMUNITIES_LIMIT, toCommunityRef, type CommunityDetail, type CommunitySummary } from "./community";

/**
 * The community mirror: hivemind_app.hive_communities copied into our `community` table. There
 * are only a few thousand, so the stream re-reads all of them every COMMUNITY_SYNC_INTERVAL_HOURS,
 * paged by hivemind id. The cursor holds the last id of a sync in progress and is null between
 * syncs, so an interrupted sync resumes where it stopped.
 */

const COMMUNITY_PAGE_SIZE = 1_000;
const HAFSQL_TIMEOUT_MS = 30_000;

interface HafsqlCommunityRow {
  id: number;
  name: string;
  title: string | null;
  about: string | null;
  description: string | null;
  lang: string | null;
  is_nsfw: boolean | null;
  subscribers: number | null;
  num_authors: number | null;
  rank: number | null;
  created_at: Date;
}

export interface CommunityRecord {
  name: string;
  title: string;
  about: string;
  description: string;
  lang: string | null;
  isNsfw: boolean;
  subscribers: number;
  numAuthors: number;
  rank: number;
  createdAt: Date;
}

/** The ONE place a hivemind community row becomes a stored community. */
export function toCommunityRecord(row: HafsqlCommunityRow): CommunityRecord {
  const lang = row.lang?.trim().toLowerCase() ?? "";
  return {
    name: row.name,
    title: row.title?.trim() || row.name,
    about: row.about ?? "",
    description: row.description ?? "",
    lang: lang === "" ? null : lang,
    isNsfw: row.is_nsfw ?? false,
    subscribers: row.subscribers ?? 0,
    numAuthors: row.num_authors ?? 0,
    rank: row.rank ?? 0,
    createdAt: row.created_at,
  };
}

const COMMUNITY_WRITE: BulkWrite = {
  table: "community",
  key: ["name"],
  touch: "synced_at",
  columns: [
    { name: "name", type: "text" },
    { name: "title", type: "text" },
    { name: "about", type: "text" },
    { name: "description", type: "text" },
    { name: "lang", type: "text" },
    { name: "is_nsfw", type: "boolean" },
    { name: "subscribers", type: "integer" },
    { name: "num_authors", type: "integer" },
    { name: "rank", type: "integer" },
    { name: "created_at", type: "timestamptz" },
  ],
};

const toCommunityColumns = (record: CommunityRecord) => ({
  name: record.name,
  title: record.title,
  about: record.about,
  description: record.description,
  lang: record.lang,
  is_nsfw: record.isNsfw,
  subscribers: record.subscribers,
  num_authors: record.numAuthors,
  rank: record.rank,
  created_at: record.createdAt,
});

/** Syncs every community when the last full sync is older than the interval, or one is unfinished. */
export async function syncCommunities(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("communities");

  const due =
    state.completedAt === null ||
    Date.now() - state.completedAt.getTime() >= COMMUNITY_SYNC_INTERVAL_HOURS * 3_600_000;
  if (state.cursor === null && !due) {
    return { stream: "communities", read: 0, written: 0, skipped: "synced recently", hafsql: stats };
  }

  let stored = state.cursor;
  let read = 0;
  let written = 0;
  for (;;) {
    const rows = await query<HafsqlCommunityRow>(
      `SELECT id, name, title, about, description, lang, is_nsfw, subscribers, num_authors, rank,
              created_at
       FROM hivemind_app.hive_communities
       WHERE id > $1 ORDER BY id LIMIT $2`,
      [stored ?? "0", COMMUNITY_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    const last = rows.length < COMMUNITY_PAGE_SIZE;
    // The last page closes the sync: the cursor goes back to null.
    const next = last ? null : String(rows[rows.length - 1].id);
    written += await commitPage("communities", stored, next, (tx) =>
      bulkUpsert(tx, COMMUNITY_WRITE, rows.map(toCommunityRecord).map(toCommunityColumns)),
    );
    stored = next;
    read += rows.length;
    if (last) break;
    await pauseBetweenPages();
  }

  const durationMs = Math.round(performance.now() - started);
  await finishRun("communities", { completed: true, count: written, durationMs });
  return { stream: "communities", read, written, hafsql: stats };
}

// ---------------------------------------------------------------------------------------------
// Reads for the UI.

/** The ONE place a stored community becomes a CommunitySummary. */
export function toCommunitySummary(row: { name: string; title: string; subscribers: number }): CommunitySummary {
  return { ...toCommunityRef(row.name, row.title), subscribers: row.subscribers };
}

/**
 * The most subscribed communities, NSFW ones left out (the public-feed rule). Cached across
 * requests for an hour (`cacheLife("hours")`): the mirror re-syncs communities every 6 hours and
 * subscriber counts move slowly. `connection()` keeps it out of the build-time prerender, so
 * `next build` never needs the database; the cached result is still shared by every request.
 */
export async function getPopularCommunities(): Promise<CommunitySummary[]> {
  await connection();
  return cachedPopularCommunities();
}

async function cachedPopularCommunities(): Promise<CommunitySummary[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const rows = await getDb().community.findMany({
    where: { isNsfw: false },
    orderBy: [{ subscribers: "desc" }, { name: "asc" }],
    take: POPULAR_COMMUNITIES_LIMIT,
    select: { name: true, title: true, subscribers: true },
  });
  return rows.map(toCommunitySummary);
}

/** The ONE place a stored community becomes a CommunityDetail. */
export function toCommunityDetail(row: {
  name: string;
  title: string;
  subscribers: number;
  about: string;
  numAuthors: number;
}): CommunityDetail {
  return { ...toCommunitySummary(row), about: row.about.trim(), activeAuthors: row.numAuthors };
}

/**
 * One community from the mirror, or null when it is not mirrored. Cached for an hour like the
 * popular list: communities re-sync every 6 hours. `connection()` keeps it out of the prerender.
 */
export async function getCommunity(name: string): Promise<CommunityDetail | null> {
  await connection();
  return cachedCommunity(name);
}

async function cachedCommunity(name: string): Promise<CommunityDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const row = await getDb().community.findUnique({
    where: { name },
    select: { name: true, title: true, subscribers: true, about: true, numAuthors: true },
  });
  return row ? toCommunityDetail(row) : null;
}

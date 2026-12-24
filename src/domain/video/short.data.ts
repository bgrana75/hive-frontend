import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { routes } from "@/config/routes";
import { excerptOf, payoutDisplay, type PayoutDisplay } from "@/domain/content/content";
import { THREESPEAK_PLAYER_ORIGIN } from "@/config/threespeak";
import {
  cursorState,
  decodeForYouCursor,
  encodeForYouCursor,
  START_FOR_YOU,
  type Affinity,
  type ForYouBreakdown,
  type ForYouCursor,
  type ForYouViewer,
  type SeenStats,
} from "@/domain/feed/for-you";
import { HOT_INPUT_COLUMNS, toHotCandidate, type HotInputRow } from "@/domain/feed/hot-inputs.data";
import { ANONYMOUS_VIEWER, explainShort, PUBLIC_AFFINITY, rankShorts, shortsPage, type ShortCandidate } from "@/domain/feed/shorts";
import { proxiedImageUrl } from "@/domain/media/media";
import { IS_PUBLIC_POST, POSTS_CACHE_TAG, POSTS_WITH_COMMUNITY } from "@/domain/post/post.data";
import { postVideoOf } from "@/domain/post/post-video";
import { REBLOG_COUNT_COLUMN } from "@/domain/reblog/reblog.data";
import { IS_PUBLIC_SNAP } from "@/domain/snap/snap.data";
import { toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { createLogger } from "@/server/logger";
import { threeSpeak, type ThreeSpeakShort } from "@/server/threespeak";

import { reachesBefore, SHORT_CANDIDATES, SHORTS_PAGE_SIZE, shortKeysOf, type ShortKey, type ShortsPage, type ShortVideo } from "./short";

/**
 * The Shorts DAL, the public part (no session, so `pnpm feed:report` can load it; the per-user feed
 * is short-feed.data.ts). Rules: src/domain/video/short.ts and src/domain/feed/shorts.ts.
 *
 * Two cached reads, both public data, the same for everyone (never keyed by a user):
 * - **Keys** (`cachedShortKeys`): which shorts exist, from 3Speak's read API (`latestShorts`, newest
 *   first), the last SHORT_CANDIDATES.windowDays: 2–3 GETs of 100 shorts. Cached per process,
 *   revalidated every 3 minutes in the background (KEYS_CACHE_LIFE), so 3Speak sees at most a
 *   handful of requests per 3 minutes however busy the site. When 3Speak fails, the last keys read
 *   are used and the feed says so (`degraded`); with none, the view says 3Speak is unavailable.
 * - **Candidates** (`getShortCandidates`): those keys joined to OUR mirror by the Hive post (author,
 *   permlink): Hot's inputs (our likes, reply stats, penalties, the automated-account rule) and the
 *   public-content rules (IS_PUBLIC_POST for root posts, IS_PUBLIC_SNAP for snaps). Revalidated like
 *   Hot (30 s): likes and replies move faster than the list of shorts.
 * The logged-out feed's pages are cached on top (`getPublicShortsPage`); a logged-in reader's pages
 * are ranked per request and never cached (short-feed.data.ts).
 */

const log = createLogger("shorts");

/** Every caller has called `connection()` first, so these never run while prerendering. */
const KEYS_CACHE_LIFE = { stale: 30, revalidate: 180, expire: 600 } as const;
const CANDIDATES_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 240 } as const;

/** The last keys read from 3Speak in this process: what a degraded feed shows while 3Speak is down. */
let lastKeys: ShortKey[] | null = null;

/**
 * The newest shorts of the window, read page by page: the first two pages at once (a week is about
 * 175 shorts), a third only when the second still reaches into the window. A failed later page
 * keeps the earlier ones; a failed first page throws.
 */
export async function readShortKeys(now: Date): Promise<ShortKey[]> {
  const client = threeSpeak();
  const since = new Date(now.getTime() - SHORT_CANDIDATES.windowDays * 86_400_000);
  const { pageLimit, maxPages } = SHORT_CANDIDATES;
  const [first, second] = await Promise.allSettled([client.latestShorts(1, pageLimit), client.latestShorts(2, pageLimit)]);
  if (first.status === "rejected") throw first.reason;
  const listed: ThreeSpeakShort[] = [...first.value.shorts];
  if (reachesBefore(first.value.shorts, since) && second.status === "fulfilled") {
    listed.push(...second.value.shorts);
    for (let page = 3; page <= maxPages && reachesBefore(listed, since) && page <= second.value.totalPages; page += 1) {
      const next = await client.latestShorts(page, pageLimit).catch(() => null);
      if (!next) break;
      listed.push(...next.shorts);
    }
  }
  return shortKeysOf(listed.filter((short) => short.createdAt.getTime() > since.getTime()));
}

async function cachedShortKeys(): Promise<ShortKey[]> {
  "use cache";
  cacheLife(KEYS_CACHE_LIFE);
  cacheTag("shorts");
  const keys = await readShortKeys(new Date());
  lastKeys = keys;
  return keys;
}

/** The keys, or the last ones read (degraded) when 3Speak cannot be read; null with none at all. */
async function currentShortKeys(): Promise<{ keys: ShortKey[]; degraded: boolean } | null> {
  try {
    return { keys: await cachedShortKeys(), degraded: false };
  } catch (error) {
    log.info(`3speak unavailable: ${error instanceof Error ? error.message : "unknown"}`);
    return lastKeys ? { keys: lastKeys, degraded: true } : null;
  }
}

/** A candidate with its Hive permlink and what the player and the still need (from its key). */
export type ShortEntry = ShortCandidate & { permlink: string; asset: string; thumbnail: string | null };

export interface ShortCandidates {
  asOf: string;
  entries: ShortEntry[];
  degraded: boolean;
}

/**
 * The keys joined to the mirror: each short's ranking inputs, for those the public rules allow. One
 * query over at most ~300 keys by the (author, permlink) unique index. A key the mirror lacks (not
 * ingested yet, or older than the window) is left out.
 */
export async function loadShortEntries(keys: readonly ShortKey[], asOf: Date): Promise<ShortEntry[]> {
  if (keys.length === 0) return [];
  const since = new Date(asOf.getTime() - SHORT_CANDIDATES.windowDays * 86_400_000);
  const rows = await getDb().$queryRaw<(HotInputRow & { permlink: string })[]>`
    SELECT ${HOT_INPUT_COLUMNS}, c.permlink
    FROM unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
    JOIN ${POSTS_WITH_COMMUNITY} ON c.author = k.author AND c.permlink = k.permlink
    WHERE c.created_at > ${since} AND ((${IS_PUBLIC_POST}) OR (${IS_PUBLIC_SNAP}))`;
  const byKey = new Map(keys.map((key) => [`${key.author}/${key.permlink}`, key]));
  return rows.flatMap((row) => {
    const key = byKey.get(`${row.author}/${row.permlink}`);
    return key ? [{ ...toHotCandidate(row), permlink: key.permlink, asset: key.asset, thumbnail: key.thumbnail }] : [];
  });
}

/** The candidates (keys from 3Speak, inputs from our mirror), cached like Hot's snapshot. Throws only when 3Speak was never read. */
async function cachedShortCandidates(): Promise<ShortCandidates | null> {
  "use cache";
  cacheLife(CANDIDATES_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG, "shorts");
  const current = await currentShortKeys();
  if (!current) return null;
  const asOf = new Date();
  return { asOf: asOf.toISOString(), entries: await loadShortEntries(current.keys, asOf), degraded: current.degraded };
}

/** The Shorts candidates of the moment, or null when 3Speak is unavailable and was never read. Public: the same for everyone. */
export const getShortCandidates = (): Promise<ShortCandidates | null> => cachedShortCandidates();

// ---------------------------------------------------------------------------------------------
// Cards

interface ShortRow {
  id: number;
  author: string;
  permlink: string;
  kind: "POST" | "SNAP";
  title: string;
  body: string;
  image: string | null;
  created_at: Date;
  reply_count: number;
  like_count: number | bigint;
  pending_payout_hbd: bigint;
  payout_hbd: bigint;
  reblog_count: number | null;
}

/** Longest caption, in characters (the slide shows two or three lines; the page has the rest). */
const CAPTION_MAX_LENGTH = 200;

/** The ONE place a mirror row and its key become a ShortVideo. */
export function toShortVideo(row: ShortRow, media: { asset: string; thumbnail: string | null }, asOf: Date): ShortVideo | null {
  // The player of the asset, through the one embed rule (`embedOf`): what a post leading with it gets.
  const lead = postVideoOf(`${THREESPEAK_PLAYER_ORIGIN}/embed?v=${media.asset}`);
  if (lead === null) return null;
  const still = media.thumbnail ?? row.image;
  const payout: PayoutDisplay = payoutDisplay({ createdAt: row.created_at, pendingPayoutHbd: row.pending_payout_hbd, payoutHbd: row.payout_hbd }, asOf);
  const post = row.kind === "POST";
  return {
    id: row.id,
    author: toUserRef(row.author),
    permlink: row.permlink,
    url: post ? routes.post(row.author, row.permlink) : routes.snap(row.author, row.permlink),
    kind: post ? "post" : "snap",
    title: post ? row.title.trim() : "",
    caption: excerptOf(row.body, CAPTION_MAX_LENGTH),
    video: lead.video,
    stillUrl: still === null ? null : proxiedImageUrl(still),
    createdAt: row.created_at.toISOString(),
    replyCount: row.reply_count,
    likeCount: Number(row.like_count),
    payout,
    ...(post && row.reblog_count !== null ? { reblogCount: Number(row.reblog_count) } : {}),
  };
}

/** The shorts' cards by mirror id, in the order given; one query by primary key. One deleted since it was ranked is skipped. */
export async function shortVideosByIds(ids: readonly number[], entries: readonly ShortEntry[], asOf: Date): Promise<ShortVideo[]> {
  if (ids.length === 0) return [];
  const rows = await getDb().$queryRaw<ShortRow[]>`
    SELECT c.id, c.author, c.permlink, c.kind, c.title, c.body, c.images[1] AS image, c.created_at, c.reply_count,
      COALESCE(l.count, 0) AS like_count, c.pending_payout_hbd, c.payout_hbd, ${REBLOG_COUNT_COLUMN} AS reblog_count
    FROM content c LEFT JOIN like_count l ON l.author = c.author AND l.permlink = c.permlink
    WHERE c.id IN (${Prisma.join(ids)}) AND NOT c.deleted`;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const media = new Map(entries.map((entry) => [entry.id, entry]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    const entry = media.get(id);
    const video = row && entry ? toShortVideo(row, entry, asOf) : null;
    return video ? [video] : [];
  });
}

// ---------------------------------------------------------------------------------------------
// Pages

/** What a ranked page needs to know about the reader: their profile, reading history and mutes (logged out: none). */
export interface ShortsReader {
  affinity: Affinity;
  seen: ReadonlyMap<number, SeenStats>;
  viewer: ForYouViewer;
}

export const PUBLIC_READER: ShortsReader = { affinity: PUBLIC_AFFINITY, seen: new Map(), viewer: ANONYMOUS_VIEWER };

/**
 * One ranked page over the candidates for `reader`, after `cursor` (null: the first page). Every page
 * of one scroll ranks with the first page's clock (`asOf` travels in the cursor). Uncached.
 */
export async function rankedShortsPage(candidates: ShortCandidates, reader: ShortsReader, cursor: ForYouCursor | null): Promise<ShortsPage> {
  const asOf = new Date(cursor?.asOf ?? candidates.asOf);
  const ranking = rankShorts(candidates.entries, reader.affinity, reader.seen, reader.viewer, asOf);
  const page = shortsPage(ranking, candidates.entries, cursor ? cursorState(cursor) : START_FOR_YOU, SHORTS_PAGE_SIZE);
  return {
    shorts: await shortVideosByIds(page.items.map(({ id }) => id), candidates.entries, asOf),
    nextCursor: page.hasMore ? encodeForYouCursor(asOf, page.cursor) : null,
    asOf: asOf.toISOString(),
  };
}

/** A cursor from the browser, or null (the first page) for anything malformed. */
export const decodeShortsCursor = (cursor: string | null): ForYouCursor | null => decodeForYouCursor(cursor);

/**
 * A page of the logged-out feed, cached across requests like Hot's pages (the candidates and the
 * cursor are the key; nothing about a reader). Null when 3Speak is unavailable and was never read.
 */
export async function getPublicShortsPage(cursor: ForYouCursor | null): Promise<{ page: ShortsPage; degraded: boolean } | null> {
  "use cache";
  cacheLife(CANDIDATES_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG, "shorts");
  const candidates = await getShortCandidates();
  if (!candidates) return null;
  return { page: await rankedShortsPage(candidates, PUBLIC_READER, cursor), degraded: candidates.degraded };
}

// ---------------------------------------------------------------------------------------------
// The report (`pnpm feed:report --shorts`)

export interface ShortsReportItem {
  rank: number;
  author: string;
  permlink: string;
  asset: string;
  breakdown: ForYouBreakdown;
  exploration: boolean;
  capDeferred: boolean;
}

/**
 * The first `limit` shorts of the logged-out feed as it would show now, with each score's parts and
 * the read timings: for the report, not the UI. Uncached: reads 3Speak (2–3 GETs) and the mirror.
 */
export async function explainShortsFeed(limit: number): Promise<{ asOf: Date; keys: number; candidates: number; items: ShortsReportItem[]; timings: { threespeakMs: number; mirrorMs: number } }> {
  const asOf = new Date();
  const started = Date.now();
  const keys = await readShortKeys(asOf);
  const read = Date.now();
  const entries = await loadShortEntries(keys, asOf);
  const joined = Date.now();
  const ranking = rankShorts(entries, PUBLIC_AFFINITY, new Map(), ANONYMOUS_VIEWER, asOf);
  const page = shortsPage(ranking, entries, START_FOR_YOU, limit);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const items = page.items.flatMap((item, index) => {
    const entry = byId.get(item.id);
    if (!entry) return [];
    const breakdown = explainShort(entry, PUBLIC_AFFINITY, undefined, ANONYMOUS_VIEWER, asOf);
    return [{ rank: index + 1, author: entry.author, permlink: entry.permlink, asset: entry.asset, breakdown, exploration: item.exploration, capDeferred: item.capDeferred }];
  });
  return { asOf, keys: keys.length, candidates: entries.length, items, timings: { threespeakMs: read - started, mirrorMs: joined - read } };
}

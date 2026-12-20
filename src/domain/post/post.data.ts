import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import { toCommunityRef } from "@/domain/community/community";
import { excerptOf, payoutDisplay } from "@/domain/content/content";
import { proxiedImageUrl } from "@/domain/media/media";
import { toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import {
  decodeCursor,
  encodeCursor,
  HOT_WINDOW_DAYS,
  mobileMediaOf,
  POST_PAGE_SIZE,
  rankedAfter,
  rankHot,
  type FeedCursor,
  type PostFeedPage,
  type PostSort,
  type PostSummary,
} from "./post";

/**
 * The posts DAL: feeds read from our mirror (`content`, kind POST), never from HafSQL at request
 * time (CLAUDE.md §6).
 *
 * Caching (CLAUDE.md §4): the logged-out feed is public and the same for everyone, so pages are
 * cached across requests with `'use cache'`. Lifetime `FEED_CACHE_LIFE`:
 * - revalidate 60 s: the ingest writes every 5 minutes, so a page is at most a minute behind the
 *   mirror, and the database sees about one feed query per sort per minute however busy the site.
 * - expire 4 min: under 5 minutes, so Next.js keeps the feed out of the build-time prerender (a
 *   "dynamic hole", cacheLife docs "Prerendering behavior"): `next build` never needs the
 *   database, and an idle server never serves a feed older than 4 minutes.
 * - stale 30 s: the client router's minimum.
 * The public functions also call `connection()` first, so nothing here runs while prerendering
 * even if the lifetime is changed later.
 */

const FEED_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 240 } as const;
/** Tag for on-demand invalidation of every posts feed (e.g. after our own post is published). */
export const POSTS_CACHE_TAG = "posts";

/** `c` = the post, `m` = its community (needed by IS_PUBLIC_POST). */
const POSTS_WITH_COMMUNITY = Prisma.sql`content c LEFT JOIN community m ON m.name = c.community`;

/**
 * The ONE rule for which posts a logged-out, public feed may show: root posts, not deleted, not
 * tagged nsfw, not in a community flagged NSFW. Every feed query has it in its WHERE clause, over
 * POSTS_WITH_COMMUNITY.
 */
const IS_PUBLIC_POST = Prisma.sql`c.kind = 'POST'
  AND NOT c.deleted
  AND NOT ('nsfw' = ANY(c.tags))
  AND m.is_nsfw IS NOT TRUE`;

/** A feed row: the columns the card needs, already joined. */
interface PostRow {
  id: number;
  author: string;
  permlink: string;
  title: string;
  excerpt: string | null;
  /** Only selected while `excerpt` is not derived yet (see `backfillExcerpts`). */
  body: string | null;
  image: string | null;
  community: string | null;
  community_title: string | null;
  topic: string | null;
  created_at: Date;
  reply_count: number;
  // int from like_count; typed wide in case the column grows to bigint.
  like_count: number | bigint;
  pending_payout_hbd: bigint;
  payout_hbd: bigint;
}

const POST_COLUMNS = Prisma.sql`c.id, c.author, c.permlink, c.title, c.excerpt,
  CASE WHEN c.excerpt IS NULL THEN c.body END AS body,
  c.images[1] AS image, c.community, m.title AS community_title, c.tags[1] AS topic, c.created_at,
  c.reply_count, COALESCE(l.count, 0) AS like_count, c.pending_payout_hbd, c.payout_hbd`;

const LIKE_COUNT_JOIN = Prisma.sql`LEFT JOIN like_count l ON l.author = c.author AND l.permlink = c.permlink`;

/**
 * The ONE place a feed row becomes a PostSummary. Add a card field or rule here and nowhere else.
 * `asOf` is when the page was computed: payout state is relative to it.
 */
export function toPostSummary(row: PostRow, asOf: Date): PostSummary {
  const excerpt = row.excerpt ?? excerptOf(row.body ?? "");
  const thumbnailUrl = row.image === null ? null : proxiedImageUrl(row.image);
  const topic = row.community === null && row.topic ? { tag: row.topic, url: routes.topic(row.topic) } : null;
  return {
    id: row.id,
    author: toUserRef(row.author),
    permlink: row.permlink,
    url: routes.post(row.author, row.permlink),
    title: row.title.trim(),
    excerpt,
    thumbnailUrl,
    community: row.community === null ? null : toCommunityRef(row.community, row.community_title),
    topic,
    createdAt: row.created_at.toISOString(),
    replyCount: row.reply_count,
    likeCount: Number(row.like_count),
    payout: payoutDisplay(
      { createdAt: row.created_at, pendingPayoutHbd: row.pending_payout_hbd, payoutHbd: row.payout_hbd },
      asOf,
      SITE.defaultLocale,
    ),
    mobileMedia: mobileMediaOf(thumbnailUrl, excerpt),
  };
}

/**
 * One page of the public Posts feed in `sort` order, after `cursor` (null for the first page).
 * Cached across requests; see the module comment.
 */
export async function getPostFeed(sort: PostSort, cursor: string | null): Promise<PostFeedPage> {
  await connection();
  return cachedPostFeed(sort, decodeCursor(sort, cursor));
}

async function cachedPostFeed(sort: PostSort, cursor: FeedCursor | null): Promise<PostFeedPage> {
  "use cache";
  cacheLife(FEED_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  return sort === "new"
    ? newPage(cursor?.sort === "new" ? cursor : null)
    : hotPage(cursor?.sort === "hot" ? cursor : null);
}

/** New: newest first, keyset on (created_at, id). */
async function newPage(cursor: Extract<FeedCursor, { sort: "new" }> | null): Promise<PostFeedPage> {
  const asOf = new Date();
  const after = cursor
    ? Prisma.sql`AND (c.created_at, c.id) < (${new Date(cursor.createdAt)}, ${cursor.id})`
    : Prisma.empty;
  const rows = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    WHERE ${IS_PUBLIC_POST} ${after}
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT ${POST_PAGE_SIZE + 1}`;
  const page = rows.slice(0, POST_PAGE_SIZE);
  const last = page.at(-1);
  return {
    posts: page.map((row) => toPostSummary(row, asOf)),
    nextCursor:
      rows.length > POST_PAGE_SIZE && last
        ? encodeCursor({ sort: "new", createdAt: last.created_at.toISOString(), id: last.id })
        : null,
    asOf: asOf.toISOString(),
  };
}

interface HotCandidates {
  asOf: string;
  candidates: { id: number; likes: number; humanRepliers: number; createdAt: Date }[];
}

/**
 * Hot candidates: every public post of the last HOT_WINDOW_DAYS with its ranking inputs (no
 * bodies; about 8,000 small rows). Cached on its own so every Hot page in the same minute ranks
 * the same snapshot. Likes leave out self-likes (LIKES_SPEC §7).
 */
async function getHotCandidates(): Promise<HotCandidates> {
  "use cache";
  cacheLife(FEED_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const asOf = new Date();
  const since = new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const rows = await getDb().$queryRaw<{ id: number; created_at: Date; human_replier_count: number; likes: bigint }[]>`
    SELECT c.id, c.created_at, c.human_replier_count,
      (SELECT count(*) FROM "like" k
        WHERE k.author = c.author AND k.permlink = c.permlink AND k.account <> c.author) AS likes
    FROM ${POSTS_WITH_COMMUNITY}
    WHERE ${IS_PUBLIC_POST} AND c.created_at > ${since}`;
  return {
    asOf: asOf.toISOString(),
    candidates: rows.map((row) => ({
      id: row.id,
      likes: Number(row.likes),
      humanRepliers: row.human_replier_count,
      createdAt: row.created_at,
    })),
  };
}

/**
 * Hot: quality × freshness (`hotScore`), ranked in memory over the candidates. Every page of one
 * scroll ranks with the first page's `asOf`, so the order stays put while the user reads; the
 * keyset is (score, id).
 */
async function hotPage(cursor: Extract<FeedCursor, { sort: "hot" }> | null): Promise<PostFeedPage> {
  const snapshot = await getHotCandidates();
  const asOf = new Date(cursor?.asOf ?? snapshot.asOf);
  const ranked = rankHot(snapshot.candidates, asOf);
  const remaining = rankedAfter(ranked, cursor ? { score: cursor.score, id: cursor.id } : null);
  const page = remaining.slice(0, POST_PAGE_SIZE);
  if (page.length === 0) return { posts: [], nextCursor: null, asOf: asOf.toISOString() };

  const rows = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    WHERE ${IS_PUBLIC_POST} AND c.id IN (${Prisma.join(page.map(({ id }) => id))})`;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const last = page[page.length - 1];
  return {
    // A post deleted (or pruned) since the snapshot is skipped.
    posts: page.flatMap(({ id }) => {
      const row = byId.get(id);
      return row ? [toPostSummary(row, asOf)] : [];
    }),
    nextCursor:
      remaining.length > POST_PAGE_SIZE
        ? encodeCursor({ sort: "hot", asOf: asOf.toISOString(), score: last.score, id: last.id })
        : null,
    asOf: asOf.toISOString(),
  };
}

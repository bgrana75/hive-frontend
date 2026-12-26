import "server-only";

import { cacheLife } from "next/cache";
import { connection } from "next/server";

import { IS_PUBLIC_POST, NOT_CROSS_POST, POSTS_WITH_COMMUNITY, scopeFilter } from "@/domain/post/post.data";
import { getTagActivity } from "@/domain/post/topic-directory.data";
import { IS_PUBLIC_SNAP } from "@/domain/snap/snap.data";
import { getDb } from "@/server/db";

import {
  communityEntry,
  landingEntries,
  MAX_POST_SITEMAPS,
  MAX_URLS_PER_SITEMAP,
  postEntry,
  POSTS_PER_SITEMAP,
  profileEntry,
  TOPIC_MIN_POSTS,
  topicEntry,
  type SitemapId,
} from "./sitemap";

/**
 * The sitemaps' rows, from OUR mirror only (never HafSQL): the feeds' public rules decide what is
 * listed (IS_PUBLIC_POST, IS_PUBLIC_SNAP, the videos scope's `scopeFilter`), so nothing muted,
 * hidden, greyed, NSFW or deleted is ever named; cross-posts are left out (NOT_CROSS_POST: their
 * page is canonical to the original, which is listed itself). Every read is bounded by the mirror's 30-day
 * retention and by a LIMIT, and cached an hour across requests (search engines read sitemaps a few
 * times a day; a post published since then is found through the feeds' links meanwhile). The
 * public functions call `connection()` first, so `next build` never needs the database.
 *
 * Indexes relied on (prisma/migrations, docs/SEO.md "Queries"):
 * - posts pages: `content_kind_created_at_idx` (kind, created_at DESC) walked in order, the
 *   community join by its primary key; OFFSET at most (MAX_POST_SITEMAPS − 1) × POSTS_PER_SITEMAP.
 * - counts, communities, profiles, newest dates: the same index for `kind = 'POST'` / `'SNAP'`
 *   over the 30-day mirror, then an aggregate (tens of thousands of rows).
 * - topics: the topic directory's cached aggregate (`getTagActivity`), shared with search.
 */

/** An hour fresh, served stale while refreshing, dropped after a day idle. */
const SITEMAP_CACHE_LIFE = { stale: 3_600, revalidate: 3_600, expire: 86_400 } as const;

const iso = (date: Date | null) => (date === null ? null : date.toISOString());

/** How many public posts the mirror holds (capped where the post sitemaps end): the index's posts chunks. */
export async function countSitemapPosts(): Promise<number> {
  await connection();
  return cachedPostCount();
}

async function cachedPostCount(): Promise<number> {
  "use cache";
  cacheLife(SITEMAP_CACHE_LIFE);
  const cap = MAX_POST_SITEMAPS * POSTS_PER_SITEMAP;
  const [row] = await getDb().$queryRaw<{ posts: bigint }[]>`
    SELECT count(*) AS posts FROM (SELECT 1 FROM ${POSTS_WITH_COMMUNITY} WHERE ${IS_PUBLIC_POST} AND ${NOT_CROSS_POST} LIMIT ${cap}) AS listed`;
  return Number(row?.posts ?? 0);
}

/** A child sitemap's entries. */
export async function getSitemapEntries(id: SitemapId) {
  await connection();
  if (id.kind === "posts") return cachedPostEntries(id.chunk);
  if (id.kind === "topics") return (await getTagActivity()).filter((topic) => topic.posts >= TOPIC_MIN_POSTS).slice(0, MAX_URLS_PER_SITEMAP).map(topicEntry);
  if (id.kind === "communities") return cachedCommunityEntries();
  if (id.kind === "profiles") return cachedProfileEntries();
  return cachedLandingEntries();
}

async function cachedLandingEntries() {
  "use cache";
  cacheLife(SITEMAP_CACHE_LIFE);
  const db = getDb();
  const [[posts], [snaps]] = await Promise.all([
    db.$queryRaw<{ newest: Date | null; newest_video: Date | null }[]>`
      SELECT max(c.created_at) AS newest,
             max(c.created_at) FILTER (WHERE TRUE ${scopeFilter({ kind: "videos", source: "all" })}) AS newest_video
      FROM ${POSTS_WITH_COMMUNITY} WHERE ${IS_PUBLIC_POST} AND ${NOT_CROSS_POST}`,
    db.$queryRaw<{ newest: Date | null }[]>`SELECT max(c.created_at) AS newest FROM content c WHERE ${IS_PUBLIC_SNAP}`,
  ]);
  return landingEntries({ posts: iso(posts?.newest ?? null), videos: iso(posts?.newest_video ?? null), snaps: iso(snaps?.newest ?? null) });
}

async function cachedCommunityEntries() {
  "use cache";
  cacheLife(SITEMAP_CACHE_LIFE);
  const rows = await getDb().$queryRaw<{ name: string; last_post_at: Date }[]>`
    SELECT c.community AS name, max(c.created_at) AS last_post_at
    FROM ${POSTS_WITH_COMMUNITY}
    WHERE ${IS_PUBLIC_POST} AND c.community IS NOT NULL
    GROUP BY c.community
    ORDER BY last_post_at DESC
    LIMIT ${MAX_URLS_PER_SITEMAP}`;
  return rows.map((row) => communityEntry({ name: row.name, lastPostAt: row.last_post_at.toISOString() }));
}

async function cachedProfileEntries() {
  "use cache";
  cacheLife(SITEMAP_CACHE_LIFE);
  const rows = await getDb().$queryRaw<{ account: string; last_post_at: Date }[]>`
    SELECT c.author AS account, max(c.created_at) AS last_post_at
    FROM ${POSTS_WITH_COMMUNITY}
    WHERE ${IS_PUBLIC_POST}
    GROUP BY c.author
    ORDER BY last_post_at DESC
    LIMIT ${MAX_URLS_PER_SITEMAP}`;
  return rows.map((row) => profileEntry({ account: row.account, lastPostAt: row.last_post_at.toISOString() }));
}

async function cachedPostEntries(chunk: number) {
  "use cache";
  cacheLife(SITEMAP_CACHE_LIFE);
  const rows = await getDb().$queryRaw<{ author: string; permlink: string; created_at: Date; edited_at: Date | null }[]>`
    SELECT c.author, c.permlink, c.created_at, c.edited_at
    FROM ${POSTS_WITH_COMMUNITY}
    WHERE ${IS_PUBLIC_POST} AND ${NOT_CROSS_POST}
    ORDER BY c.created_at DESC, c.id DESC
    OFFSET ${chunk * POSTS_PER_SITEMAP} LIMIT ${POSTS_PER_SITEMAP}`;
  return rows.map((row) => postEntry({ author: row.author, permlink: row.permlink, createdAt: row.created_at.toISOString(), editedAt: iso(row.edited_at) }));
}

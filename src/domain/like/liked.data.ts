import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { contentKey } from "@/domain/content/content";
import { chainContentByKeys, type ChainContent } from "@/domain/content/content.data";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { chainPostSummaries, mirroredPostSummaries } from "@/domain/post/post.data";
import { chainSnapSummaries, mirroredSnapSummaries } from "@/domain/snap/snap.data";
import { REFUSED, refusable, shortenOnFallback } from "@/domain/source/source.data";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import { decodeLikedCursor, encodeLikedCursor, LIKED_PAGE_SIZE, type LikedCursor, type LikedItem, type LikedPage } from "./like";

/**
 * What an account liked (its profile's Likes tab), from our likes index (the `like` table, written
 * by the ingest from the chain's `like` custom_json: likes are public). Its own module because it
 * reads the post and snap DALs, which read like.data.ts for counts.
 *
 * A page: the account's likes by `like (account, liked_at DESC)` (migration
 * 20261224070000_like_by_account; without it the primary key's account prefix and a sort), then
 * the liked items as their normal cards from our mirror, and the few the mirror does not hold
 * (older than 30 days) from HafSQL by key in one lookup. A liked reply (likes are allowed on any
 * comment) is not shown: the tab lists posts and snaps. Others see what the public lists show;
 * the account itself also sees liked items that are hidden from others.
 *
 * Cached across requests per account, page and viewer kind: 1 minute (likes are indexed every
 * 30 seconds).
 */

const LIKED_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 600 } as const;
/** Tag of one account's Likes pages. */
export const likedTag = (account: string) => `liked:${account}`;

/**
 * One page of the posts and snaps `account` liked, newest like first, after `cursor` (null for the
 * first page). `own`: the account itself is reading. `mirrorOnly`: liked items outside the mirror are
 * left out instead of read from the chain (a page whose chain reads the reader's browser makes,
 * docs/HAFSQL_NOTES.md §20). Throws when a page needs HafSQL and it fails.
 */
export async function getLikedContent(account: string, cursor: string | null, own = false, { mirrorOnly = false } = {}): Promise<LikedPage> {
  await connection();
  if (!isAccountName(account)) return { items: [], nextCursor: null, asOf: new Date().toISOString() };
  return cachedLikedContent(account, decodeLikedCursor(cursor), own, mirrorOnly);
}

async function cachedLikedContent(account: string, cursor: LikedCursor | null, own: boolean, mirrorOnly: boolean): Promise<LikedPage> {
  "use cache";
  cacheLife(LIKED_CACHE_LIFE);
  cacheTag(likedTag(account));
  const asOf = new Date();
  const after = cursor
    ? Prisma.sql`AND (k.liked_at, k.author, k.permlink) < (${new Date(cursor.likedAt)}, ${cursor.author}, ${cursor.permlink})`
    : Prisma.empty;
  const likes = await getDb().$queryRaw<{ author: string; permlink: string; liked_at: Date }[]>`
    SELECT k.author, k.permlink, k.liked_at FROM "like" k
    WHERE k.account = ${account} ${after}
    ORDER BY k.liked_at DESC, k.author DESC, k.permlink DESC
    LIMIT ${LIKED_PAGE_SIZE + 1}`;
  const page = likes.slice(0, LIKED_PAGE_SIZE);
  const viewer = own ? account : null;

  const [posts, snaps] = await Promise.all([mirroredPostSummaries(page, asOf, viewer), mirroredSnapSummaries(page, asOf, viewer)]);
  const missing = page.filter(({ author, permlink }) => {
    const key = contentKey(author, permlink);
    return !posts.has(key) && !snaps.has(key);
  });
  // Not in the mirror: older than its 30 days (or hidden from this reader, then hidden again here).
  const read = missing.length === 0 || mirrorOnly ? new Map<string, ChainContent>() : await refusable("like.older", () => chainContentByKeys(missing), REFUSED);
  const chain = read === REFUSED ? new Map<string, ChainContent>() : read;
  shortenOnFallback(...[...chain.values()].map((content) => content.source));
  const [chainPosts, chainSnaps] = await Promise.all([
    chainPostSummaries([...chain.values()], asOf, viewer),
    chainSnapSummaries([...chain.values()], asOf, viewer),
  ]);

  const items = page.flatMap(({ author, permlink, liked_at: likedAt }): LikedItem[] => {
    const key = contentKey(author, permlink);
    const post = posts.get(key) ?? chainPosts.get(key);
    if (post) return [{ key, likedAt: likedAt.toISOString(), kind: "post", post }];
    const snap = snaps.get(key) ?? chainSnaps.get(key);
    return snap ? [{ key, likedAt: likedAt.toISOString(), kind: "snap", snap }] : [];
  });
  const last = page.at(-1);
  return {
    items,
    nextCursor:
      likes.length > LIKED_PAGE_SIZE && last
        ? encodeLikedCursor({ likedAt: last.liked_at.toISOString(), author: last.author, permlink: last.permlink })
        : null,
    asOf: asOf.toISOString(),
    ...(read === REFUSED ? { degraded: "refused" as const } : {}),
  };
}

/**
 * The mirror ids of the posts `account` liked between `from` and `before` (For you leaves them
 * out: dealt with). By `like (account, liked_at DESC)`, then the mirror's (author, permlink) key.
 * A like can only come after its post, so the candidate window's start bounds it.
 */
export async function likedContentIds(account: string, from: Date, before: Date): Promise<number[]> {
  const rows = await getDb().$queryRaw<{ id: number }[]>`
    SELECT c.id
    FROM "like" l
    JOIN content c ON c.author = l.author AND c.permlink = l.permlink
    WHERE l.account = ${account} AND l.liked_at > ${from} AND l.liked_at < ${before}`;
  return rows.map(({ id }) => id);
}

import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { toUserRef } from "@/domain/user/user";
import { getDb } from "@/server/db";

import { LIKERS_PAGE_SIZE, likersCursor, parseLikersCursor, type LikersPage } from "./like";

/**
 * Who liked an item (the list behind the heart's count), from our likes index: the `like` table by
 * its (author, permlink) index, newest like first, keyset on (liked_at, account). Likes are public
 * on chain. Read-only. Its own module because like.data.ts is loaded by the ingest job, outside
 * Next.js's cache. Cached 30 s per item and page (the ingest indexes likes every 30 seconds; the
 * viewer's own new like is shown by the browser until then).
 */

const LIKERS_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 300 } as const;

/** Tag of one item's likers list. */
export const likersTag = (author: string, permlink: string) => `likers:${author}/${permlink}`;

/** One page of an item's likers after `cursor` (null: the first page); a forged cursor reads nothing. */
export async function getLikers(author: string, permlink: string, cursor: string | null): Promise<LikersPage> {
  "use cache";
  cacheLife(LIKERS_CACHE_LIFE);
  cacheTag(likersTag(author, permlink));
  const after = cursor ? parseLikersCursor(cursor) : null;
  if (cursor && !after) return { likers: [], next: null };
  const rows = await getDb().$queryRaw<{ account: string; liked_at: Date }[]>`
    SELECT account, liked_at FROM "like"
    WHERE author = ${author} AND permlink = ${permlink}
    ${after ? Prisma.sql`AND (liked_at, account) < (${new Date(after.likedAt)}::timestamptz, ${after.account})` : Prisma.empty}
    ORDER BY liked_at DESC, account DESC
    LIMIT ${LIKERS_PAGE_SIZE + 1}`;
  const likers = rows.slice(0, LIKERS_PAGE_SIZE).map((row) => ({ liker: toUserRef(row.account), likedAt: row.liked_at.toISOString() }));
  return { likers, next: rows.length > LIKERS_PAGE_SIZE ? likersCursor(likers[likers.length - 1]) : null };
}

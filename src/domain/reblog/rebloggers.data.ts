import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import { parseRebloggersCursor, REBLOGGERS_PAGE_SIZE, rebloggersCursor, type RebloggersPage } from "./reblog";
import { SHARED_BY_OTHERS } from "./reblog.data";

/**
 * Who reblogged a post (the list behind the Reblog control's count), from our reblog index: the
 * `reblog` table by its (author, permlink) index, newest first, keyset on (reblogged_at, account).
 * Others only: the author's own reblog (a post put on their blog) is not listed. Reblogs are public
 * on chain. Read-only. Its own module because reblog.data.ts is loaded by the
 * ingest job, outside Next.js's cache. Cached 30 s per post and page (the ingest indexes reblogs
 * every 30 seconds), and expired after the viewer's own reblog here.
 */

const REBLOGGERS_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 300 } as const;

/** Tag of one post's rebloggers list. */
export const rebloggersTag = (author: string, permlink: string) => `rebloggers:${author}/${permlink}`;

/** Marks one post's rebloggers list stale (after a reblog here). Server Actions only. */
export function invalidateRebloggers(author: string, permlink: string): void {
  revalidateTag(rebloggersTag(author, permlink), "max");
}

/** One page of a post's rebloggers after `cursor` (null: the first page); a forged cursor reads nothing. */
export async function getRebloggers(author: string, permlink: string, cursor: string | null): Promise<RebloggersPage> {
  "use cache";
  cacheLife(REBLOGGERS_CACHE_LIFE);
  cacheTag(rebloggersTag(author, permlink));
  const after = cursor ? parseRebloggersCursor(cursor) : null;
  if (cursor && !after) return { rebloggers: [], next: null };
  const rows = await getDb().$queryRaw<{ account: string; reblogged_at: Date }[]>`
    SELECT r.account, r.reblogged_at FROM reblog r
    WHERE r.author = ${author} AND r.permlink = ${permlink} AND ${SHARED_BY_OTHERS}
    ${after ? Prisma.sql`AND (r.reblogged_at, r.account) < (${new Date(after.rebloggedAt)}::timestamptz, ${after.account})` : Prisma.empty}
    ORDER BY r.reblogged_at DESC, r.account DESC
    LIMIT ${REBLOGGERS_PAGE_SIZE + 1}`;
  const rebloggers = rows.slice(0, REBLOGGERS_PAGE_SIZE).map((row) => ({ reblogger: toUserRef(row.account), rebloggedAt: row.reblogged_at.toISOString() }));
  return { rebloggers, next: rows.length > REBLOGGERS_PAGE_SIZE ? rebloggersCursor(rebloggers[rebloggers.length - 1]) : null };
}

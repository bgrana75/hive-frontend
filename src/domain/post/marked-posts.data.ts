import "server-only";

import type { PostFeedPage } from "./post";
import { getPostSummariesByKeys } from "./post.data";
import { decodeMarkedCursor, encodeMarkedCursor, MARKED_PAGE_SIZE } from "./marked-posts";

/**
 * The DAL half of a marked list (marked-posts.ts): the keyset over (created_at desc, author,
 * permlink) that both tables' (account, created_at) index serves, and the page built from the rows.
 * The caller reads its own table with `markedQuery(account, cursor)` and hands the rows to
 * `markedPage`.
 */

/** One marked row, as the lists read it. */
export interface MarkedRow {
  author: string;
  permlink: string;
  createdAt: Date;
}

/** The Prisma `findMany` arguments for one page of an account's marked rows after `cursor` (one row more, to know there is a next page). */
export function markedQuery(account: string, cursor: string | null) {
  const after = decodeMarkedCursor(cursor);
  const at = after ? new Date(after.at) : null;
  return {
    where: {
      account,
      ...(after && at
        ? {
            OR: [
              { createdAt: { lt: at } },
              { createdAt: at, author: { gt: after.author } },
              { createdAt: at, author: after.author, permlink: { gt: after.permlink } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" as const }, { author: "asc" as const }, { permlink: "asc" as const }],
    take: MARKED_PAGE_SIZE + 1,
    select: { author: true, permlink: true, createdAt: true },
  };
}

/**
 * The page for the rows `markedQuery` read: the cards by key (`getPostSummariesByKeys`: the mirror,
 * else the post's cached page; a post deleted since is left out) and the next cursor.
 */
export async function markedPage(rows: readonly MarkedRow[]): Promise<PostFeedPage> {
  const page = rows.slice(0, MARKED_PAGE_SIZE);
  const asOf = new Date();
  const posts = await getPostSummariesByKeys(page, asOf);
  const last = page.at(-1);
  return {
    posts,
    nextCursor:
      rows.length > MARKED_PAGE_SIZE && last ? encodeMarkedCursor({ at: last.createdAt.toISOString(), author: last.author, permlink: last.permlink }) : null,
    asOf: asOf.toISOString(),
  };
}

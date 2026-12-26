import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { POST_PAGE_SIZE, type PostFeedPage } from "@/domain/post/post";
import { getPostSummariesByIds, IS_PUBLIC_POST, NOT_CROSS_POST, POSTS_CACHE_TAG, POSTS_WITH_COMMUNITY } from "@/domain/post/post.data";
import { accountAgeDays } from "@/domain/user/account-age";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import { START_CAP_CURSOR } from "./feed";
import {
  decodeNewUsersCursor,
  encodeNewUsersCursor,
  NEW_USERS,
  newUsersPage,
  newUsersSince,
  type NewUsersCandidate,
  type NewUsersWindow,
} from "./new-users";

/**
 * The New users feed's DAL (rules in new-users.ts). Public: the same for everyone and cached like
 * Hot. Posts come from the mirror (its 30 days), authors' ages from `account_age` (the ingest's
 * `account-ages` stream); nothing is asked of HafSQL at request time.
 */

/** Like Hot's snapshot: every page of the same half minute pages the same list. */
const NEW_USERS_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 240 } as const;

/**
 * The ONE place the New users rule becomes SQL, ANDed after IS_PUBLIC_POST over POSTS_WITH_COMMUNITY
 * joined with `account_age a`: the author's account was created since `since`, the author is not an
 * automated account, and the post is not an empty shell (NEW_USERS.minWordsWithoutImage).
 */
export function newUsersFilter(since: Date): Prisma.Sql {
  return Prisma.sql`AND a.created_at >= ${since}
    AND NOT EXISTS (SELECT 1 FROM automated_account x WHERE x.account = c.author)
    AND NOT (coalesce(c.word_count, 0) < ${NEW_USERS.minWordsWithoutImage} AND cardinality(c.images) = 0)`;
}

interface Snapshot {
  asOf: string;
  candidates: (NewUsersCandidate & { joined: number })[];
}

/** The window's candidates (small rows, no bodies), cached per window. */
async function getNewUsersCandidates(window: NewUsersWindow): Promise<Snapshot> {
  "use cache";
  cacheLife(NEW_USERS_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const asOf = new Date();
  const rows = await getDb().$queryRaw<{ id: number; author: string; created_at: Date; joined: Date }[]>`
    SELECT c.id, c.author, c.created_at, a.created_at AS joined
    FROM ${POSTS_WITH_COMMUNITY} JOIN account_age a ON a.account = c.author
    WHERE ${IS_PUBLIC_POST} AND ${NOT_CROSS_POST} ${newUsersFilter(newUsersSince(window, asOf))}`;
  return {
    asOf: asOf.toISOString(),
    candidates: rows.map((row) => ({ id: row.id, author: row.author, community: null, createdAt: row.created_at.getTime(), joined: row.joined.getTime() })),
  };
}

/** One page of the New users feed for `window` after `cursor` (null or anything malformed: the first page). */
export async function getNewUsersFeed(window: NewUsersWindow, cursor: string | null): Promise<PostFeedPage> {
  await connection();
  const snapshot = await getNewUsersCandidates(window);
  const asOf = new Date(snapshot.asOf);
  const page = newUsersPage(snapshot.candidates, decodeNewUsersCursor(window, cursor) ?? START_CAP_CURSOR, POST_PAGE_SIZE);
  const joined = new Map(snapshot.candidates.map((candidate) => [candidate.id, candidate.joined]));
  const posts = await getPostSummariesByIds(
    page.items.map(({ id }) => id),
    asOf,
  );
  return {
    posts: posts.map((post) => {
      const created = joined.get(post.id);
      return created === undefined ? post : { ...post, newAuthorDays: accountAgeDays(new Date(created), asOf) };
    }),
    nextCursor: page.hasMore ? encodeNewUsersCursor(window, page.cursor) : null,
    asOf: asOf.toISOString(),
  };
}

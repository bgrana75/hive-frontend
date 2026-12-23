import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { connection } from "next/server";

import { decodeCursor } from "@/domain/post/post";
import { newPage } from "@/domain/post/post.data";
import { getSession } from "@/domain/session/session.data";
import { pendingActions } from "@/domain/viewer/viewer.data";
import { Prisma } from "@/generated/prisma/client";
import { hafsql } from "@/server/hafsql";

import { FOLLOWING_MAX_ACCOUNTS, followedAuthors, followingTag, type FollowGraph, type FollowingFeedResult } from "./following";

/**
 * The Following feed's DAL (see following.ts for the rules).
 *
 * - The follow list is the user's on-chain list from HafSQL (`hafsql.follows`, plus their mutes from
 *   `hafsql.mutes` in the same round trip), so everyone they already follow appears from day one.
 *   Cached per account (`followingTag`), revalidated every 2 minutes, and marked stale when they
 *   follow or unfollow here (`invalidateFollowedAccounts`, from the posting action's effects).
 *   Because HafSQL lags the chain by a block or more, a follow made here is also applied at once
 *   from the user's pending actions (`followedAuthors`), until HafSQL has it.
 * - The posts come from our mirror with New's query narrowed to those authors (`newPage`): the same
 *   public-post rule and cursor. They are per user and uncached (the query takes under 20 ms with
 *   10,000 authors), and the session is read here, so nothing of this enters a shared cache.
 * - HafSQL unavailable: `getFollowingFeed` throws; the page's error boundary shows the degraded state.
 */

/** Per account. A follow made elsewhere shows within about 2 minutes; one made here at once (pending). */
const FOLLOW_LIST_CACHE_LIFE = { stale: 30, revalidate: 120, expire: 600 } as const;
/** The feed needs the list, so one retry; a slow node then fails the tab, not the page. */
const READ_OPTIONS = { timeoutMs: 5_000, maxAttempts: 2 } as const;

/**
 * Whom `account` follows and mutes on chain. Both by the views' unique (follower, following) index;
 * measured 170–390 ms for lists of 70 to 1,950 rows (2026-12-22).
 */
export async function readFollowGraph(account: string): Promise<FollowGraph> {
  "use cache";
  cacheLife(FOLLOW_LIST_CACHE_LIFE);
  cacheTag(followingTag(account));
  const rows = await hafsql.query<{ name: string; muted: boolean }>(
    `(SELECT following_name AS name, false AS muted FROM hafsql.follows WHERE follower_name = $1 LIMIT $2)
     UNION ALL
     (SELECT muted_name, true FROM hafsql.mutes WHERE muter_name = $1 LIMIT $2)`,
    [account, FOLLOWING_MAX_ACCOUNTS],
    READ_OPTIONS,
  );
  return {
    following: rows.filter(({ muted }) => !muted).map(({ name }) => name),
    muted: rows.filter(({ muted }) => muted).map(({ name }) => name),
  };
}

/** Marks `account`'s cached follow list stale (after they follow or unfollow here). Server Actions only. */
export function invalidateFollowedAccounts(account: string): void {
  revalidateTag(followingTag(account), "max");
}

/**
 * One page of the logged-in user's Following feed after `cursor` (null for the first page; New's
 * cursor shape), or `not-logged-in`. Throws when HafSQL cannot give the follow list.
 */
export async function getFollowingFeed(cursor: string | null): Promise<FollowingFeedResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const [graph, pending] = await Promise.all([readFollowGraph(session.account), pendingActions(session.account).catch(() => [])]);
  const authors = followedAuthors(graph, pending);
  if (authors.length === 0) {
    return { status: "ok", followingCount: 0, page: { posts: [], nextCursor: null, asOf: new Date().toISOString() } };
  }
  const after = decodeCursor("new", cursor);
  const page = await newPage(after?.sort === "new" ? after : null, Prisma.sql`AND c.author = ANY(${authors}::text[])`);
  return { status: "ok", followingCount: authors.length, page };
}

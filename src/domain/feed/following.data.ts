import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import { decodeCursor } from "@/domain/post/post";
import { authoredEntries, entriesPage } from "@/domain/post/post.data";
import { reblogEntries } from "@/domain/reblog/reblog.data";
import { getSession } from "@/domain/session/session.data";
import { REFUSED, refusable, shortenOnFallback, unlessRefused, type Refused } from "@/domain/source/source.data";
import { pendingActions } from "@/domain/viewer/viewer.data";
import { Prisma } from "@/generated/prisma/client";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import {
  FOLLOWING_MAX_ACCOUNTS,
  FOLLOWING_MAX_LIST_MUTED,
  followedAuthors,
  followingTag,
  rebloggedExcluded,
  type FollowGraph,
  type FollowingFeedResult,
} from "./following";

/**
 * The Following feed's DAL (see following.ts for the rules).
 *
 * - The follow list is the user's on-chain list from HafSQL (`hafsql.follows`, plus their mutes from
 *   `hafsql.mutes` and the accounts muted by the mute lists they follow, hivemind's `follow_muted`
 *   joined to `muted`, in the same round trip), so everyone they already follow appears from day one.
 *   Cached per account (`followingTag`), revalidated every 2 minutes, and marked stale when they
 *   follow or unfollow here (`invalidateFollowedAccounts`, from the posting action's effects).
 *   Because HafSQL lags the chain by a block or more, a follow made here is also applied at once
 *   from the user's pending actions (`followedAuthors`), until HafSQL has it.
 * - The posts come from our mirror (`entriesPage`): those authors' posts and the posts they
 *   reblogged (our reblog index, `reblogEntries`), each once, with New's public-post rule and cursor.
 *   Posts reblogged from outside the mirror's 30 days are left out: 3 of 1,270 reblogs in a day
 *   (2026-12-24), and a keyed HafSQL read per page of a per-user feed is not worth them. Per user
 *   and uncached, and the session is read here, so nothing of this enters a shared cache.
 * - HafSQL unavailable: the follow list comes from a Hive API node (`readFollowGraph`); when both
 *   fail, `getFollowingFeed` throws and the page's error boundary shows the degraded state.
 */

/** Per account. A follow made elsewhere shows within about 2 minutes; one made here at once (pending). */
const FOLLOW_LIST_CACHE_LIFE = { stale: 30, revalidate: 120, expire: 600 } as const;
/** The feed needs the list, so one retry; a slow node then fails the tab, not the page. */
const READ_OPTIONS = { timeoutMs: 5_000, maxAttempts: 2 } as const;

/** Rows per `condenser_api.get_following` call: the node's maximum. */
const FOLLOW_RPC_PAGE = 1_000;
/** Pages the fallback reads: up to 5,000 follows and 2,000 mutes (the HafSQL read takes 10,000 of each). */
const FOLLOW_RPC_MAX_PAGES = { blog: 5, ignore: 2 } as const;
const FOLLOW_RPC_OPTIONS = { timeoutMs: 4_000 } as const;

const followRowsSchema = z.array(z.object({ following: z.string() }));

/**
 * Whom `account` follows (`blog`) or mutes (`ignore`), from a Hive API node: `get_following` pages
 * by name, each starting at the previous page's last name (included again, so dropped). Stops after
 * FOLLOW_RPC_MAX_PAGES; `capped` says the list may be longer.
 */
async function readChainFollows(account: string, what: "blog" | "ignore"): Promise<{ names: string[]; capped: boolean }> {
  const names: string[] = [];
  let start = "";
  for (let page = 0; page < FOLLOW_RPC_MAX_PAGES[what]; page++) {
    const rows = await hiveRpc.call("condenser_api.get_following", [account, start, what, FOLLOW_RPC_PAGE], followRowsSchema, FOLLOW_RPC_OPTIONS);
    const fresh = rows.map(({ following }) => following).filter((name) => name !== start);
    names.push(...fresh);
    if (rows.length < FOLLOW_RPC_PAGE) return { names, capped: false };
    start = rows[rows.length - 1].following;
  }
  return { names, capped: true };
}

const followListSchema = z.array(z.object({ name: z.string() }));
/** Mute lists the fallback reads per user (hivemind had at most 12 per user on 2026-12-23); more: degraded. */
const MUTE_LISTS_MAX = 10;

/**
 * The accounts muted by the mute lists `account` follows, from a Hive API node: `bridge.get_follow_list`
 * (`follow_muted` for the lists, then `muted` of each; each answer is the whole list). Never throws:
 * a list it cannot read leaves the result `capped` (degraded), the feed still shows.
 */
async function readChainListMutes(account: string): Promise<{ names: string[]; capped: boolean }> {
  try {
    const lists = await hiveRpc.call("bridge.get_follow_list", { observer: account, follow_type: "follow_muted" }, followListSchema, FOLLOW_RPC_OPTIONS);
    const read = lists.slice(0, MUTE_LISTS_MAX);
    const muted = await Promise.all(
      read.map(({ name }) => hiveRpc.call("bridge.get_follow_list", { observer: name, follow_type: "muted" }, followListSchema, FOLLOW_RPC_OPTIONS)),
    );
    const names = [...new Set(muted.flat().map(({ name }) => name))].slice(0, FOLLOWING_MAX_LIST_MUTED);
    return { names, capped: lists.length > read.length };
  } catch {
    return { names: [], capped: true };
  }
}

/**
 * The follow graph from a Hive API node (the fallback; uncached), degraded when a list is longer
 * than it reads. `muteLists`: also the accounts muted by the mute lists the account follows.
 */
export async function readChainFollowGraph(account: string, { muteLists = false }: { muteLists?: boolean } = {}): Promise<FollowGraph> {
  const [following, muted, lists] = await Promise.all([
    readChainFollows(account, "blog"),
    readChainFollows(account, "ignore"),
    muteLists ? readChainListMutes(account) : null,
  ]);
  const degraded = following.capped || muted.capped || lists?.capped;
  return { following: following.names, muted: muted.names, ...(lists ? { listMuted: lists.names } : {}), ...(degraded ? { degraded: true } : {}) };
}

/**
 * Whom `account` follows and mutes on chain, and whom the mute lists it follows mute. All by unique
 * (follower, following) indexes; measured 170–390 ms for lists of 70 to 1,950 rows (2026-12-22),
 * and 0.5–0.7 s with two followed mute lists (1,870 accounts, 2026-12-23). When HafSQL is
 * unavailable, from a Hive API node (`readChainFollowGraph`), degraded when a list is longer than
 * the fallback reads or a mute list could not be read. `ReadRefusedError` when the reads were
 * refused now.
 */
export async function readFollowGraph(account: string): Promise<FollowGraph> {
  return unlessRefused("follow.graph", await cachedFollowGraph(account));
}

/** The follow graph, or REFUSED when the reads were refused now (cached seconds). */
async function cachedFollowGraph(account: string): Promise<FollowGraph | Refused> {
  "use cache";
  cacheLife(FOLLOW_LIST_CACHE_LIFE);
  cacheTag(followingTag(account));
  return refusable("follow.graph", () => readFollowGraphNow(account), REFUSED);
}

async function readFollowGraphNow(account: string): Promise<FollowGraph> {
  const { value, source } = await readWithFallback<FollowGraph>({
    name: "follow.graph",
    budget: "list",
    primary: async () => {
      const rows = await hafsql.query<{ name: string; rel: "follow" | "mute" | "list" }>(
        `(SELECT following_name AS name, 'follow' AS rel FROM hafsql.follows WHERE follower_name = $1 LIMIT $2)
         UNION ALL
         (SELECT muted_name, 'mute' FROM hafsql.mutes WHERE muter_name = $1 LIMIT $2)
         UNION ALL
         (SELECT a.name, 'list'
          FROM hivemind_app.follow_muted fm
          JOIN hivemind_app.muted m ON m.follower = fm.following
          JOIN hivemind_app.hive_accounts a ON a.id = m.following
          WHERE fm.follower = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
          LIMIT $3)`,
        [account, FOLLOWING_MAX_ACCOUNTS, FOLLOWING_MAX_LIST_MUTED],
        READ_OPTIONS,
      );
      const names = (rel: string) => rows.filter((row) => row.rel === rel).map(({ name }) => name);
      return { following: names("follow"), muted: names("mute"), listMuted: [...new Set(names("list"))] };
    },
    fallback: () => readChainFollowGraph(account, { muteLists: true }),
  });
  shortenOnFallback(source);
  return value;
}

/** Marks `account`'s cached follow list stale (after they follow or unfollow here). Server Actions only. */
export function invalidateFollowedAccounts(account: string): void {
  revalidateTag(followingTag(account), "max");
}

/**
 * One page of the logged-in user's Following feed after `cursor` (null for the first page; New's
 * cursor shape, over the time each post reached the feed), or `not-logged-in`. Throws when HafSQL cannot give the follow list.
 */
export async function getFollowingFeed(cursor: string | null): Promise<FollowingFeedResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const [graph, pending] = await Promise.all([cachedFollowGraph(session.account), pendingActions(session.account).catch(() => [])]);
  if (graph === REFUSED) {
    // Nothing could be read now: an empty page that says so (not "you follow no one").
    return { status: "ok", followingCount: 0, page: { posts: [], nextCursor: null, asOf: new Date().toISOString() }, degraded: "refused" };
  }
  const authors = followedAuthors(graph, pending);
  if (authors.length === 0) {
    return { status: "ok", followingCount: 0, page: { posts: [], nextCursor: null, asOf: new Date().toISOString() }, ...(graph.degraded ? { degraded: true } : {}) };
  }
  const after = decodeCursor("new", cursor);
  const entries = Prisma.sql`${authoredEntries(authors)} UNION ALL ${reblogEntries(authors, rebloggedExcluded(graph, session.account))}`;
  const page = await entriesPage(after?.sort === "new" ? after : null, entries);
  return { status: "ok", followingCount: authors.length, page, ...(graph.degraded ? { degraded: true } : {}) };
}

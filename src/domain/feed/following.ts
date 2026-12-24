import type { PostFeedPage } from "@/domain/post/post";
import type { PendingActionRecord } from "@/domain/viewer/viewer";
import type { Degradable } from "@/domain/source/source";

/**
 * The Following feed (home tab `?sort=following`): posts by the accounts the logged-in user follows
 * on Hive and posts they reblogged (with a "Reblogged by" line), newest first. A post appears once,
 * when it first reached the feed: its creation when its author is followed (no reblog line then),
 * else its first reblog by someone followed (`entriesPage` in post.data.ts). Pure; the DAL is `following.data.ts`. It is deliberately unranked: no Hot
 * score, no caps, no bot / series / chat-room penalties (the user chose these accounts); only the
 * public-post rule (moderation, NSFW, deleted), the user's own mutes and the mute lists they follow
 * apply (RECOMMENDER.md §12).
 */

/**
 * Most followed accounts read per user. The largest real lists we found are ~1,700 (2026-12-22);
 * 10,000 keeps HafSQL's read bounded (index on follower) and our `author = ANY($1)` query under
 * 20 ms measured. A longer list is cut, by HafSQL's index order: rare enough to accept.
 */
export const FOLLOWING_MAX_ACCOUNTS = 10_000;

/** The cache tag of an account's follow list; invalidated when they follow or unfollow here. */
export const followingTag = (account: string) => `following:${account}`;

/**
 * Whom an account follows and mutes on chain (HafSQL), as read. `degraded`: read from the Hive API
 * fallback, which reads only the first few thousand of each list (or could not read a mute list).
 */
export interface FollowGraph extends Degradable {
  following: string[];
  /** The account's own mutes. */
  muted: string[];
  /**
   * Accounts muted by the mute lists the account follows (`follow_muted`): with `muted`, what
   * hivemind calls the observer's muted accounts (`muted_accounts_by_id_view`), which Hive
   * front-ends' feeds leave out. Blacklists (`follow_blacklisted`) are labels there, never a filter,
   * so they are not read. Absent where the caller did not ask for them.
   */
  listMuted?: string[];
}

/** Most accounts read from followed mute lists per user: the largest list is ~1,000 (2026-12-23), at most 12 lists per user. */
export const FOLLOWING_MAX_LIST_MUTED = 10_000;

/**
 * Everyone the viewer does not want to see: their own mutes and the accounts muted by the mute
 * lists they follow (hivemind's `muted_accounts_by_id_view`). The ONE muted set every surface
 * applies: Following (authors and reblogs), For you, notifications, and the collapse of comments
 * and snaps in the browser (viewer batch). A degraded graph whose list mutes could not be read
 * has none, so only the own mutes apply.
 */
export function mutedAccounts(graph: Pick<FollowGraph, "muted" | "listMuted">): Set<string> {
  return new Set([...graph.muted, ...(graph.listMuted ?? [])]);
}

/**
 * The authors whose posts the Following feed shows: the on-chain follows, plus follows made here
 * that HafSQL has not indexed yet (pending value 1), minus unfollows made here (pending value 0),
 * minus anyone the user mutes or a mute list they follow mutes (as hivemind's own feed does, even
 * for someone they follow). Sorted and unique, so the query is the same for the same list.
 */
export function followedAuthors(graph: FollowGraph, pending: readonly PendingActionRecord[]): string[] {
  const authors = new Set(graph.following);
  for (const { kind, target, value } of pending) {
    if (kind !== "follow") continue;
    if (value === 0) authors.delete(target);
    else authors.add(target);
  }
  for (const name of mutedAccounts(graph)) authors.delete(name);
  return [...authors].sort();
}

/**
 * Authors whose posts never come in through a reblog: the viewer's mutes, the accounts muted by the
 * mute lists they follow (as for authors they follow), and the viewer (their own post reblogged by
 * someone they follow is not news to them). Sorted and unique.
 */
export function rebloggedExcluded(graph: FollowGraph, viewer: string): string[] {
  return [...mutedAccounts(graph).add(viewer)].sort();
}

/**
 * What the Following tab shows. `followingCount` (authors after mutes) tells "you follow nobody"
 * from "nobody you follow posted lately" when the page is empty.
 */
export type FollowingFeedResult =
  | { status: "not-logged-in" }
  | ({ status: "ok"; page: PostFeedPage; followingCount: number } & Degradable);

/**
 * Why the Following tab has nothing to show, or null when it has posts:
 * - `logged-out`: invite to log in; `no-follows`: the user follows nobody (after mutes);
 * - `no-posts`: nobody they follow posted or reblogged within the mirror's window (docs/INGEST.md retention).
 */
export type FollowingEmptyReason = "logged-out" | "no-follows" | "no-posts";

export function followingEmptyReason(result: FollowingFeedResult): FollowingEmptyReason | null {
  if (result.status === "not-logged-in") return "logged-out";
  if (result.page.posts.length > 0) return null;
  return result.followingCount === 0 ? "no-follows" : "no-posts";
}

import "server-only";

import { getPostFeed } from "@/domain/post/post.data";
import type { PostFeedPage } from "@/domain/post/post";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { authorizeAction } from "@/domain/session/session.data";
import { parseSnapFilter, type SnapTimelinePage } from "@/domain/snap/snap";
import { getSnapTimeline } from "@/domain/snap/snap.data";
import { createLogger } from "@/server/logger";

import { getForYouFeed } from "./for-you.data";
import { getFollowingFeed } from "./following.data";
import { isPersonalFreshList, postFreshItems, snapFreshItems, type FreshItem, type FreshList } from "./fresh";
import { getNewUsersFeed } from "./new-users.data";

const log = createLogger("fresh.data");

export type FreshListResult =
  | { status: "ok"; items: FreshItem[]; page?: PostFeedPage | SnapTimelinePage }
  | { status: "forbidden-origin" | "not-logged-in" | "rate-limited" | "unavailable" };

/**
 * A list's first page now, for the "New posts" check (its items' keys and times only) or for the
 * reader's press (`withPage`: the whole page, which the list shows in place of its pages). Reuses the
 * readers of the first render, so a public list costs no new query: it is the same cached first page
 * every reader of that list shares (`getPostFeed`, `getNewUsersFeed`, `getSnapTimeline`). The per-user
 * lists check the origin and the session like their Load more actions (`authorizeAction`; the
 * account is the session's) and are rate limited per account (`listFresh`).
 */
export async function readFreshList(list: FreshList, withPage: boolean): Promise<FreshListResult> {
  if (isPersonalFreshList(list)) {
    const auth = await authorizeAction();
    if (!auth.ok) return { status: auth.error };
    const limit = await hitRateLimit("listFresh", auth.session.account);
    if (!limit.allowed) return { status: "rate-limited" };
  }
  try {
    const page = await firstPage(list);
    if (page === null) return { status: "not-logged-in" };
    const items = "posts" in page ? postFreshItems(page.posts) : snapFreshItems(page.snaps);
    return { status: "ok", items, ...(withPage ? { page } : {}) };
  } catch (error) {
    log.error(`readFreshList ${list.kind} failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { status: "unavailable" };
  }
}

/** The list's first page through its own reader; null when a per-user list has no session after all. */
async function firstPage(list: FreshList): Promise<PostFeedPage | SnapTimelinePage | null> {
  switch (list.kind) {
    case "posts":
      return getPostFeed(list.sort, null, list.scope);
    case "new-users":
      return getNewUsersFeed(list.window, null);
    case "snaps":
      return getSnapTimeline(null, parseSnapFilter({ app: list.app, community: list.community }), list.hideAutomated);
    case "following": {
      const result = await getFollowingFeed(null);
      return result.status === "ok" && result.degraded !== "refused" ? result.page : null;
    }
    case "for-you": {
      const result = await getForYouFeed(null);
      return result.status === "ok" ? result.page : null;
    }
  }
}

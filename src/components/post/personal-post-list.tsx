"use client";

import { PostFeed } from "@/components/post/post-feed";
import type { PageResult } from "@/components/list/use-paged-list";
import type { PostFeedPage } from "@/domain/post/post";

/**
 * A private list of posts on its own page (Saved, Recently seen): the normal cards, newest first,
 * Load more through the page's own Server Action, remembered per account (`personal`), and the
 * page's empty state. One composition, so those pages differ only in their data.
 */
export function PersonalPostList({
  listKey,
  initialPage,
  load,
  empty,
  showNotInterested = false,
}: {
  /** The list's key in the list memory ("saved", "recently-seen"). */
  listKey: string;
  initialPage: PostFeedPage;
  load: (cursor: string) => Promise<PageResult<PostFeedPage>>;
  empty: { title: string; description: string };
  /** Keep cards marked "Not interested" (the Not interested page, where they are undone). */
  showNotInterested?: boolean;
}) {
  return (
    <PostFeed
      // A list newest first; the tab only names the order, Load more is the page's action.
      sort="new"
      initialPage={initialPage}
      source={{ key: listKey, load, personal: true }}
      empty={empty}
      showNotInterested={showNotInterested}
    />
  );
}

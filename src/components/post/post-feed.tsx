"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { loadMoreForYouPosts } from "@/domain/feed/for-you.actions";
import { loadMoreFollowingPosts } from "@/domain/feed/following.actions";
import { ALL_POSTS, type FeedTab, type PostFeedPage, type PostScope, type PostSummary } from "@/domain/post/post";
import { loadMorePosts } from "@/domain/post/post.actions";

import { PostCard } from "./post-card";

/** Cards whose image loads at once: what fits above the fold on a desktop. */
const EAGER_IMAGES = 2;

export type PostFeedProps = {
  /** The tab: Hot or New of `scope`, or (home only) Following or For you, which load more through their own actions. */
  sort: FeedTab;
  /** Which posts: home (default), a community, a topic, an author. Later pages are read for the same scope. */
  scope?: PostScope;
  /** The first page, rendered on the server. */
  initialPage: PostFeedPage;
  /** Posts the community's moderators pinned, shown first with a "Pinned" badge and not repeated below. */
  pinned?: PostSummary[];
  /** A list that is not a feed tab (the Saved page): its own Load-more Server Action, used instead of the tab's. */
  loadMore?: (cursor: string) => Promise<{ success: boolean; data?: PostFeedPage }>;
  /** What an empty list says, when not the feed's default. */
  empty?: { title: string; description: string };
};

/**
 * A posts feed: the cards, then "Load more" until the end. Later pages come from a Server Action
 * that reads the same DAL as the first (the cached public feed, or the per-user Following feed);
 * a post already shown (it moved between pages, or is pinned) is not repeated. Inside a community the cards leave the community out (the header says it), on a profile the author.
 * Remount it (`key={sort}`) to start over in another order.
 */
export function PostFeed({ sort, scope = ALL_POSTS, initialPage, pinned = [], loadMore: loadMoreAction, empty }: PostFeedProps) {
  const t = useTranslations("Feed");
  const [pages, setPages] = useState<PostFeedPage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;
  const hideCommunity = scope.kind === "community";
  const hideAuthor = scope.kind === "author";

  // Pinned posts may come from HafSQL (another id space), so they are matched by URL.
  const pinnedUrls = new Set(pinned.map((post) => post.url));
  const seen = new Set<number>();
  const items = pages.flatMap((page) =>
    page.posts.flatMap((post) => {
      if (seen.has(post.id) || pinnedUrls.has(post.url)) return [];
      seen.add(post.id);
      return [{ post, reference: page.asOf }];
    }),
  );

  if (items.length === 0 && pinned.length === 0) {
    if (!empty && scope.kind === "author") {
      return <EmptyState title={t("empty.author.title")} description={t("empty.author.description", { name: scope.name })} />;
    }
    return (
      <EmptyState
        title={empty?.title ?? t("empty.title")}
        description={empty?.description ?? t(scope.kind === "all" ? "empty.description" : "empty.scopedDescription")}
      />
    );
  }

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = loadMoreAction
        ? await loadMoreAction(nextCursor)
        : sort === "following"
          ? await loadMoreFollowingPosts(nextCursor)
          : sort === "for-you"
            ? await loadMoreForYouPosts(nextCursor)
            : await loadMorePosts(sort, nextCursor, scope);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(t("loadMoreError"));
    });
  };

  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {pinned.map((post, index) => (
        <PostCard
          key={`pinned:${post.url}`}
          post={post}
          reference={initialPage.asOf}
          eagerImage={index < EAGER_IMAGES}
          hideCommunity={hideCommunity}
          pinned
        />
      ))}
      {items.map(({ post, reference }, index) => (
        <PostCard
          key={post.id}
          post={post}
          reference={reference}
          eagerImage={pinned.length + index < EAGER_IMAGES}
          hideCommunity={hideCommunity}
          hideAuthor={hideAuthor}
        />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
    </div>
  );
}

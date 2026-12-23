"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { loadMoreFollowingPosts } from "@/domain/feed/following.actions";
import type { HomeFeed, PostFeedPage } from "@/domain/post/post";
import { loadMorePosts } from "@/domain/post/post.actions";

import { PostCard } from "./post-card";

/** Cards whose image loads at once: what fits above the fold on a desktop. */
const EAGER_IMAGES = 2;

export type PostFeedProps = {
  sort: HomeFeed;
  /** The first page, rendered on the server. */
  initialPage: PostFeedPage;
};

/**
 * A posts feed: the cards, then "Load more" until the end. Later pages come from a Server Action
 * that reads the same cached DAL; a post already shown (it moved between pages) is not repeated.
 * Remount it (`key={sort}`) to start over in another order.
 */
export function PostFeed({ sort, initialPage }: PostFeedProps) {
  const t = useTranslations("Feed");
  const [pages, setPages] = useState<PostFeedPage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;

  const seen = new Set<number>();
  const items = pages.flatMap((page) =>
    page.posts.flatMap((post) => {
      if (seen.has(post.id)) return [];
      seen.add(post.id);
      return [{ post, reference: page.asOf }];
    }),
  );

  if (items.length === 0) {
    return <EmptyState title={t("empty.title")} description={t("empty.description")} />;
  }

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = sort === "following" ? await loadMoreFollowingPosts(nextCursor) : await loadMorePosts(sort, nextCursor);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(t("loadMoreError"));
    });
  };

  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {items.map(({ post, reference }, index) => (
        <PostCard key={post.id} post={post} reference={reference} eagerImage={index < EAGER_IMAGES} />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
    </div>
  );
}

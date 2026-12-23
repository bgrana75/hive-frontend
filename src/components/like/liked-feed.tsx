"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { PostCard } from "@/components/post/post-card";
import { SnapCard } from "@/components/snap/snap-card";
import { EmptyState } from "@/components/ui/empty";
import { LikeIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { RelativeTime } from "@/components/ui/relative-time";
import { toast } from "@/components/ui/toast";
import type { LikedPage } from "@/domain/like/like";
import { loadMoreLiked } from "@/domain/like/liked.actions";

/**
 * What an account liked, newest like first: posts in the normal PostCard, snaps in the normal
 * SnapCard, each with its own heart and actions, then "Load more" (a Server Action reading the
 * same cached DAL). Likes are public on chain; this is the profile's Likes tab.
 */
export function LikedFeed({ account, initialPage }: { account: string; initialPage: LikedPage }) {
  const t = useTranslations("Profile");
  const [pages, setPages] = useState<LikedPage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;
  const seen = new Set<string>();
  const items = pages.flatMap((page) =>
    page.items.flatMap((item) => {
      if (seen.has(item.key)) return [];
      seen.add(item.key);
      return [{ item, reference: page.asOf }];
    }),
  );

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = await loadMoreLiked(account, nextCursor);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(t("loadMoreError"));
    });
  };

  if (items.length === 0 && nextCursor === null) {
    return <EmptyState title={t("likes.empty.title")} description={t("likes.empty.description", { name: account })} />;
  }

  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {items.map(({ item, reference }) => (
        <div key={item.key} className="flex flex-col gap-1.5 max-sm:gap-0">
          <p className="flex items-center gap-1.5 px-3 text-xs text-muted-foreground max-sm:pt-2 sm:px-1 [&_svg]:size-3.5 [&_svg]:text-like">
            <LikeIcon aria-hidden fill="currentColor" />
            {t.rich("likes.likedAt", { time: () => <RelativeTime date={item.likedAt} reference={reference} /> })}
          </p>
          {item.kind === "post" ? (
            <PostCard post={item.post} reference={reference} />
          ) : (
            <SnapCard snap={item.snap} reference={reference} />
          )}
        </div>
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
    </div>
  );
}

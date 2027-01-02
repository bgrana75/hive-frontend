"use client";

import { useTranslations } from "next-intl";
import { uniqueItems } from "@/components/list/unique-items";
import { usePagedList } from "@/components/list/use-paged-list";
import { PostCard } from "@/components/post/post-card";
import { FeedSourceProvider } from "@/components/reading/feed-source";
import { SnapCard } from "@/components/snap/snap-card";
import { SnapList } from "@/components/snap/snap-list";
import { EmptyState } from "@/components/ui/empty";
import { LikeIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { RelativeTime } from "@/components/ui/relative-time";
import type { LikedPage } from "@/domain/like/like";
import { loadMoreLiked } from "@/domain/like/liked.actions";

/**
 * What an account liked, newest like first: posts in the normal PostCard, snaps in the normal
 * SnapCard, each with its own heart and actions, then "Load more" (a Server Action reading the
 * same cached DAL). Likes are public on chain; this is the profile's Likes tab.
 */
export function LikedFeed({ account, initialPage }: { account: string; initialPage: LikedPage }) {
  const t = useTranslations("Profile");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `likes:${account}`,
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: (cursor) => loadMoreLiked(account, cursor),
    errorMessage: t("loadMoreError"),
  });
  const items = uniqueItems(pages, (page) => page.items, (item) => item.key).map(({ item, page }) => ({ item, reference: page.asOf }));

  if (items.length === 0 && done) {
    return <EmptyState title={t("likes.empty.title")} description={t("likes.empty.description", { name: account })} />;
  }

  return (
    <FeedSourceProvider source="profile">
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
              <SnapList>
                <SnapCard snap={item.snap} reference={reference} />
              </SnapList>
            )}
          </div>
        ))}
        <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
      </div>
    </FeedSourceProvider>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";

import { FreshPill } from "@/components/list/fresh-pill";
import { useArrivals } from "@/components/list/use-arrivals";
import { useFreshList } from "@/components/list/use-fresh-list";
import { usePagedList, type PageResult } from "@/components/list/use-paged-list";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { loadMoreForYouPosts } from "@/domain/feed/for-you.actions";
import { freshListOf, type FreshList } from "@/domain/feed/fresh";
import { loadMoreFollowingPosts } from "@/domain/feed/following.actions";
import { VideoCard, VideoGrid } from "@/components/video/video-card";
import { ALL_POSTS, feedLayoutOf, type FeedTab, type PostFeedPage, type PostScope, type PostSummary } from "@/domain/post/post";
import { loadMorePosts } from "@/domain/post/post.actions";

import { PostCard } from "./post-card";

/** A scope in a list key: "all", "community:hive-123", "topic:photography", "author:name", "videos:3speak". */
function scopeKey(scope: PostScope): string {
  if (scope.kind === "all") return "all";
  if (scope.kind === "topic") return `topic:${scope.tag}`;
  if (scope.kind === "videos") return `videos:${scope.source}`;
  return `${scope.kind}:${scope.name}`;
}

/** Cards whose image loads at once: what fits above the fold on a desktop. */
const EAGER_IMAGES = 2;
/** In the Videos grid: the first row at three across. */
const EAGER_GRID_IMAGES = 3;

export type PostFeedProps = {
  /** The tab: Hot or New of `scope`, or (home only) Following or For you, which load more through their own actions. */
  sort: FeedTab;
  /** Which posts: home (default), a community, a topic, an author. Later pages are read for the same scope. */
  scope?: PostScope;
  /** The first page, rendered on the server. */
  initialPage: PostFeedPage;
  /** Posts the community's moderators pinned, shown first with a "Pinned" badge and not repeated below. */
  pinned?: PostSummary[];
  /**
   * A list that is not a feed tab (the Saved page, New users, a profile's Blog view): its own
   * Load-more Server Action, used instead of the tab's, and its key in the list memory (`personal`:
   * per user).
   */
  source?: { key: string; load: (cursor: string) => Promise<PageResult<PostFeedPage>>; personal?: boolean };
  /** What an empty list says, when not the feed's default. */
  empty?: { title: string; description: string };
  /**
   * The list's "anything newer?" check (the "New posts" pill), when it is not the tab's own
   * (`freshListOf`: home, a community or a topic in Hot or New; Following; For you): New users passes
   * its window. A list with its own `source` has none unless given here.
   */
  fresh?: FreshList;
};

/**
 * A posts feed: the cards, then "Load more" until the end. Later pages come from a Server Action
 * that reads the same DAL as the first (the cached public feed, or the per-user Following feed);
 * a post already shown (it moved between pages, or is pinned) is not repeated. Inside a community the cards leave the community out (the header says it), on a profile the author.
 * The Videos view (`feedLayoutOf`) shows the same list as a grid of VideoCards.
 * Remount it (`key={sort}`) to start over in another order. The loaded pages are a remembered list
 * (`usePagedList`): going back to the feed brings them back as they were.
 */
export function PostFeed({ sort, scope = ALL_POSTS, initialPage, pinned = [], source, empty, fresh: freshList }: PostFeedProps) {
  const t = useTranslations("Feed");
  const freshText = useTranslations("Fresh");
  const { pages, loading, done, loadMore, restored, startOverWith } = usePagedList({
    listKey: source?.key ?? `posts:${sort}:${scopeKey(scope)}`,
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: (cursor) =>
      source
        ? source.load(cursor)
        : sort === "following"
          ? loadMoreFollowingPosts(cursor)
          : sort === "for-you"
            ? loadMoreForYouPosts(cursor)
            : loadMorePosts(sort, cursor, scope),
    errorMessage: t("loadMoreError"),
    personal: source ? source.personal : sort === "following" || sort === "for-you",
  });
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

  // New cards arrive softly (a new tab's first page, Load more); a list shown from memory does not.
  const listRef = useRef<HTMLDivElement>(null);
  useArrivals(
    listRef,
    items.map(({ post }) => String(post.id)),
    restored,
  );

  // "New posts": checked while the list is read; nothing changes until the reader presses the pill.
  const { fresh, loading: freshLoading, showFresh } = useFreshList<PostFeedPage>({
    list: freshList ?? (source ? null : freshListOf(sort, scope)),
    known: { keys: new Set(items.map(({ post }) => String(post.id))), first: items[0] ? String(items[0].post.id) : null, asOf: pages[0].asOf },
    onFresh: startOverWith,
    errorMessage: freshText("error"),
  });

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

  if (feedLayoutOf(scope) === "grid") {
    // The Videos view has no "New posts" check (`freshListOf`).
    return (
      <div ref={listRef} className="flex flex-col gap-2 sm:gap-3.5">
        <VideoGrid>
          {items.map(({ post, reference }, index) => (
            <div key={post.id} data-arrival={post.id} className="min-w-0">
              <VideoCard post={post} reference={reference} eager={index < EAGER_GRID_IMAGES} />
            </div>
          ))}
        </VideoGrid>
        <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
      </div>
    );
  }

  return (
    <div ref={listRef}>
      {/* Outside the column, so the pill takes no gap and nothing moves when it appears. */}
      <FreshPill fresh={fresh} kind="posts" loading={freshLoading} onPress={() => void showFresh()} />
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
          <div key={post.id} data-arrival={post.id}>
            <PostCard
              post={post}
              reference={reference}
              eagerImage={pinned.length + index < EAGER_IMAGES}
              hideCommunity={hideCommunity}
              hideAuthor={hideAuthor}
            />
          </div>
        ))}
        <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
      </div>
    </div>
  );
}

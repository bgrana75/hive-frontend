"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Fragment, Suspense, use, useEffect, useRef, useState } from "react";

import { CaughtUpDivider } from "@/components/list/caught-up-divider";
import { FreshPill } from "@/components/list/fresh-pill";
import { uniqueItems } from "@/components/list/unique-items";
import { useArrivals } from "@/components/list/use-arrivals";
import { useFreshList } from "@/components/list/use-fresh-list";
import { usePagedList, type PageResult } from "@/components/list/use-paged-list";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { FeedSourceProvider } from "@/components/reading/feed-source";
import { routes } from "@/config/routes";
import { contentKey } from "@/domain/content/content";
import { loadMoreForYouPosts } from "@/domain/feed/for-you.actions";
import { freshListOf, type FreshList } from "@/domain/feed/fresh";
import { loadMoreFollowingPosts } from "@/domain/feed/following.actions";
import { VideoCard, VideoGrid } from "@/components/video/video-card";
import type { FeedSource } from "@/domain/reading/reading";
import { ALL_POSTS, continuesOnChain, feedLayoutOf, feedSourceOf, type FeedTab, type PostFeedPage, type PostScope, type PostSummary } from "@/domain/post/post";
import { loadMorePosts } from "@/domain/post/post.actions";

import { HiddenWhenNotInterested } from "./not-interested";
import { PostCard } from "./post-card";
import { PostCardSkeleton } from "./post-card-skeleton";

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
   * The page after `initialPage`, streamed in by the server when the first page is short (a
   * community's or topic's New: the mirror held less than a page, the chain continues it). Null when
   * it could not be read: Load more then offers it again.
   */
  continuation?: Promise<PostFeedPage | null>;
  /**
   * A list that is not a feed tab (the Saved page, New users, a profile's Blog view): its own
   * Load-more Server Action, used instead of the tab's, and its key in the list memory (`personal`:
   * per user). `feed`: which list its impressions name (FEED_SOURCES), when not the tab's and scope's own (`feedSourceOf`).
   */
  source?: { key: string; load: (cursor: string) => Promise<PageResult<PostFeedPage>>; personal?: boolean; feed?: FeedSource };
  /** What an empty list says, when not the feed's default. */
  empty?: { title: string; description: string };
  /**
   * The list's "anything newer?" check (the "New posts" pill), when it is not the tab's own
   * (`freshListOf`: home, a community or a topic in Hot or New; Following; For you): New users passes
   * its window. A list with its own `source` has none unless given here.
   */
  fresh?: FreshList;
  /** Keep cards the viewer marked "Not interested" (the Not interested page); every other list hides them. */
  showNotInterested?: boolean;
};

/**
 * A posts feed: the cards, then "Load more" until the end. Later pages come from a Server Action
 * that reads the same DAL as the first (the cached public feed, or the per-user Following feed);
 * a post already shown (it moved between pages, or is pinned) is not repeated. Inside a community the cards leave the community out (the header says it), on a profile the author.
 * The Videos view (`feedLayoutOf`) shows the same list as a grid of VideoCards.
 * Remount it (`key={sort}`) to start over in another order. The loaded pages are a remembered list
 * (`usePagedList`): going back to the feed brings them back as they were. A card whose post the
 * viewer marked "Not interested" is hidden (`HiddenWhenNotInterested`), except where `showNotInterested`.
 */
export function PostFeed({ sort, scope = ALL_POSTS, initialPage, pinned = [], continuation, source, empty, fresh: freshList, showNotInterested = false }: PostFeedProps) {
  const t = useTranslations("Feed");
  const freshText = useTranslations("Fresh");
  const { pages, loading, done, loadMore, restored, startOverWith, appendAfter } = usePagedList({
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
  // The list its cards' impressions name (measurement only).
  const shownIn = source?.feed ?? feedSourceOf(sort, scope);
  const hideCommunity = scope.kind === "community";
  const hideAuthor = scope.kind === "author";
  // The streamed second page is awaited only on the first page the server gave, and only once.
  const [continuationFailed, setContinuationFailed] = useState(false);
  const after = initialPage.nextCursor;
  const awaiting = continuation !== undefined && after !== null && !restored && pages.length === 1 && pages[0] === initialPage && !continuationFailed;
  // Hot on a community or topic ranks this week only; older posts are in New.
  const olderInNew = sort === "hot" && continuesOnChain(scope) && !source;

  // Each post once, by its content key (pages from the mirror and the chain carry different ids);
  // pinned posts are shown above and not repeated.
  const items = uniqueItems(pages, (page) => page.posts, postKey, new Set(pinned.map(postKey))).map(({ item, page }) => ({
    post: item,
    reference: page.asOf,
  }));

  // For you: the "You're caught up" line above the first post shown lately (`PostFeedPage.caughtUpAt`).
  const caughtUpAt = new Set(pages.flatMap((page) => (page.caughtUpAt === undefined ? [] : [page.caughtUpAt])));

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

  if (items.length === 0 && pinned.length === 0 && awaiting) {
    return <StreamedPage promise={continuation} onPage={(page) => appendAfter(after, page)} onFail={() => setContinuationFailed(true)} />;
  }

  if (items.length === 0 && pinned.length === 0 && (done || !continuesOnChain(scope))) {
    if (olderInNew) {
      return <EmptyState title={t("hotEnd.emptyTitle")} description={t("hotEnd.emptyDescription")} action={<OlderPostsLink scope={scope} />} />;
    }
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
      <FeedSourceProvider source={shownIn}>
        <div ref={listRef} className="flex flex-col gap-2 sm:gap-3.5">
          <VideoGrid>
            {items.map(({ post, reference }, index) => (
              <HiddenWhenNotInterested key={post.id} target={targetOf(post)} keep={showNotInterested}>
                <div data-arrival={post.id} className="min-w-0">
                  <VideoCard post={post} reference={reference} eager={index < EAGER_GRID_IMAGES} />
                </div>
              </HiddenWhenNotInterested>
            ))}
          </VideoGrid>
          <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
        </div>
      </FeedSourceProvider>
    );
  }

  return (
    <FeedSourceProvider source={shownIn}>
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
            <Fragment key={post.id}>
              {caughtUpAt.has(post.id) ? <CaughtUpDivider /> : null}
              <HiddenWhenNotInterested target={targetOf(post)} keep={showNotInterested}>
                <div data-arrival={post.id}>
                  <PostCard
                    post={post}
                    reference={reference}
                    eagerImage={pinned.length + index < EAGER_IMAGES}
                    hideCommunity={hideCommunity}
                    hideAuthor={hideAuthor}
                  />
                </div>
              </HiddenWhenNotInterested>
            </Fragment>
          ))}
          {awaiting ? (
            <StreamedPage promise={continuation} onPage={(page) => appendAfter(after, page)} onFail={() => setContinuationFailed(true)} />
          ) : (
            <LoadMore
              onLoadMore={loadMore}
              loading={loading}
              done={done}
              doneNote={
                olderInNew ? (
                  <div className="flex flex-col items-center gap-2 text-center">
                    <p className="text-sm text-muted-foreground">{t("hotEnd.note")}</p>
                    <OlderPostsLink scope={scope} />
                  </div>
                ) : undefined
              }
            />
          )}
        </div>
      </div>
    </FeedSourceProvider>
  );
}

/**
 * The page the server streams in after a short first page: card skeletons while it is read, then
 * handed to the list (as if Load more had read it). Renders nothing of its own once it arrives.
 */
function StreamedPage({
  promise,
  onPage,
  onFail,
}: {
  promise: Promise<PostFeedPage | null>;
  onPage: (page: PostFeedPage) => void;
  onFail: () => void;
}) {
  return (
    <Suspense fallback={<PostCardSkeleton />}>
      <StreamedPageReader promise={promise} onPage={onPage} onFail={onFail} />
    </Suspense>
  );
}

function StreamedPageReader({ promise, onPage, onFail }: { promise: Promise<PostFeedPage | null>; onPage: (page: PostFeedPage) => void; onFail: () => void }) {
  const page = use(promise);
  const handed = useRef(false);
  useEffect(() => {
    if (handed.current) return;
    handed.current = true;
    if (page) onPage(page);
    else onFail();
  }, [page, onPage, onFail]);
  return <PostCardSkeleton />;
}

/** The way from a community's or topic's Hot to its New, where the older posts are. */
function OlderPostsLink({ scope }: { scope: PostScope }) {
  const t = useTranslations("Feed");
  return (
    <Button variant="secondary" nativeButton={false} render={<Link href={routes.scopedFeed(scope, "new")} />}>
      {t("hotEnd.action")}
    </Button>
  );
}

/** A post's identity in a list: its content key. */
const postKey = (post: PostSummary) => contentKey(post.author.name, post.permlink);

const targetOf = (post: PostSummary) => ({ author: post.author.name, permlink: post.permlink });

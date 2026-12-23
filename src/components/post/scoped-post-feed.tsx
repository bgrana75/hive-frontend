import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { DegradedNotice } from "@/components/shell/degraded-notice";
import { ErrorBoundary } from "@/components/ui/error-state";
import { getForYouFeed } from "@/domain/feed/for-you.data";
import { followingEmptyReason } from "@/domain/feed/following";
import { getFollowingFeed } from "@/domain/feed/following.data";
import { parseNewUsersWindow, type NewUsersWindow } from "@/domain/feed/new-users";
import { getNewUsersFeed } from "@/domain/feed/new-users.data";
import { parseFeedTab, type FeedTab, type PostScope, type PostSort } from "@/domain/post/post";
import { getPinnedPosts, getPostFeed } from "@/domain/post/post.data";

import { FollowingFeedEmpty } from "./following-feed-empty";
import { ForYouFeedEmpty } from "./for-you-feed-empty";
import { ForYouNotice } from "./for-you-notice";
import { NewUsersPosts, NewUsersWindowTabs } from "./new-users-feed";
import { PostFeed } from "./post-feed";
import { PostFeedSkeleton } from "./post-feed-skeleton";
import { PostSortTabs } from "./post-sort-tabs";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The ONE composition of a posts feed on a page: the scope's tabs and the feed, for any scope
 * (home, a community, a topic). The tab comes from the URL, so it streams in behind Suspense:
 * before it is known the tabs show with none selected over the skeleton. A community's Hot feed
 * starts with its pinned posts; failing to read them never fails the feed. Home's Following and
 * For you tabs are per-user feeds (`getFollowingFeed`, `getForYouFeed`: session read at request
 * time, never a shared cache), with their own empty states. Home's New users tab is public, with
 * its account-age window (`?joined=`) as a second row of pills.
 */
export function ScopedPostFeed({ scope, searchParams }: { scope: PostScope; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<FeedFallback scope={scope} />}>
      <SortedFeed scope={scope} searchParams={searchParams} />
    </Suspense>
  );
}

function SortTabsRow({ sort, scope }: { sort: FeedTab | null; scope: PostScope }) {
  return (
    <div className="px-3 pt-2.5 sm:p-0">
      <PostSortTabs sort={sort} scope={scope} />
    </div>
  );
}

function FeedFallback({ scope }: { scope: PostScope }) {
  return (
    <>
      <SortTabsRow sort={null} scope={scope} />
      <PostFeedSkeleton />
    </>
  );
}

async function SortedFeed({ scope, searchParams }: { scope: PostScope; searchParams: SearchParams }) {
  const t = await getTranslations("Feed");
  const params = await searchParams;
  const sort = parseFeedTab(scope, params.sort);
  const window = parseNewUsersWindow(params.joined);
  const error = sort === "following" ? "following.error" : sort === "for-you" ? "forYou.error" : sort === "new-users" ? "newUsers.error" : "error";
  return (
    <>
      <SortTabsRow sort={sort} scope={scope} />
      <ErrorBoundary title={t(`${error}.title`)} description={t(`${error}.description`)}>
        <Suspense key={sort === "new-users" ? `${sort}:${window}` : sort} fallback={<PostFeedSkeleton />}>
          {sort === "following" ? (
            <FollowingFirstPage />
          ) : sort === "for-you" ? (
            <ForYouFirstPage />
          ) : sort === "new-users" ? (
            <NewUsersFirstPage window={window} />
          ) : (
            <FirstPage sort={sort} scope={scope} />
          )}
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

async function FirstPage({ sort, scope }: { sort: PostSort; scope: PostScope }) {
  const [page, pinned] = await Promise.all([
    getPostFeed(sort, null, scope),
    scope.kind === "community" && sort === "hot" ? getPinnedPosts(scope.name).catch(() => []) : [],
  ]);
  return <PostFeed key={sort} sort={sort} scope={scope} initialPage={page} pinned={pinned} />;
}

/** New users (home only) is public and cached: its window choice above the posts of that window. */
async function NewUsersFirstPage({ window }: { window: NewUsersWindow }) {
  const page = await getNewUsersFeed(window, null);
  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      <div className="px-3 sm:px-0">
        <NewUsersWindowTabs window={window} />
      </div>
      <NewUsersPosts key={window} window={window} initialPage={page} />
    </div>
  );
}

/** Following (home only) is per user: read with the session at request time, never from a shared cache. */
async function FollowingFirstPage() {
  const result = await getFollowingFeed(null);
  const reason = followingEmptyReason(result);
  const notice = result.status === "ok" && result.degraded ? <DegradedNotice area="following" /> : null;
  if (result.status === "ok" && reason === null) {
    return (
      <div className="flex flex-col gap-2 sm:gap-3.5">
        {notice}
        <PostFeed key="following" sort="following" initialPage={result.page} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {notice}
      <div className="px-3 sm:px-0">
        <FollowingFeedEmpty reason={reason ?? "no-posts"} />
      </div>
    </div>
  );
}

/** For you (home only) is per user: read with the session at request time, never from a shared cache. */
async function ForYouFirstPage() {
  const result = await getForYouFeed(null);
  if (result.status !== "ok" || result.page.posts.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <ForYouFeedEmpty reason={result.status === "ok" ? "no-posts" : "logged-out"} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      <ForYouNotice mode={result.mode} />
      <PostFeed key="for-you" sort="for-you" initialPage={result.page} />
    </div>
  );
}

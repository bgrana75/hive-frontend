import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { DegradedNotice } from "@/components/shell/degraded-notice";
import { QueryBoundary } from "@/components/shell/query-boundary";
import { ErrorBoundary } from "@/components/ui/error-state";
import { getForYouFeed } from "@/domain/feed/for-you.data";
import { followingEmptyReason } from "@/domain/feed/following";
import { getFollowingFeed } from "@/domain/feed/following.data";
import { parseNewUsersWindow, type NewUsersWindow } from "@/domain/feed/new-users";
import { getNewUsersFeed } from "@/domain/feed/new-users.data";
import { isChainCursor } from "@/domain/content/content";
import { continuesOnChain, parseFeedTab, POST_PAGE_SIZE, scopeWithQuery, type PostScope, type PostSort } from "@/domain/post/post";
import { getPinnedPosts, getPostFeed } from "@/domain/post/post.data";

import { FollowingFeedEmpty } from "./following-feed-empty";
import { ForYouFeedEmpty } from "./for-you-feed-empty";
import { ForYouNotice } from "./for-you-notice";
import { NewUsersPosts } from "./new-users-feed";
import { PostFeed } from "./post-feed";
import { FeedSkeleton } from "./post-feed-skeleton";
import { FeedTabRows } from "./post-sort-tabs";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The ONE composition of a posts feed on a page: the scope's tabs and the feed, for any scope
 * (home, a community, a topic). The tabs read the URL in the browser (`FeedTabRows`), so a press
 * selects its tab at once; the list below is chosen by the query (`?sort=`, `?joined=`), so it sits
 * in a QueryBoundary: a new tab shows the skeleton immediately and streams in. A community's Hot
 * feed starts with its pinned posts; failing to read them never fails the feed. Home's Following and
 * For you tabs are per-user feeds (`getFollowingFeed`, `getForYouFeed`: session read at request
 * time, never a shared cache), with their own empty states. Home's New users tab is public, with its
 * account-age window (`?joined=`) as a second row of pills. `lead`: the page's own view switch,
 * first in the tab row (the Videos section's Videos / Shorts).
 */
export function ScopedPostFeed({ scope, searchParams, lead }: { scope: PostScope; searchParams: SearchParams; lead?: ReactNode }) {
  return (
    <>
      <FeedTabRows scope={scope} lead={lead} />
      <QueryBoundary params={FEED_QUERY} fallback={<FeedSkeleton scope={scope} />}>
        <SortedFeed scope={scope} searchParams={searchParams} />
      </QueryBoundary>
    </>
  );
}

/** The query parameters that choose a feed's list (`source`: the Videos view's filter). */
const FEED_QUERY = ["sort", "joined", "source"] as const;

async function SortedFeed({ scope: base, searchParams }: { scope: PostScope; searchParams: SearchParams }) {
  const t = await getTranslations("Feed");
  const params = await searchParams;
  const scope = scopeWithQuery(base, params);
  const sort = parseFeedTab(scope, params.sort);
  const window = parseNewUsersWindow(params.joined);
  const error = sort === "following" ? "following.error" : sort === "for-you" ? "forYou.error" : sort === "new-users" ? "newUsers.error" : "error";
  return (
    <ErrorBoundary title={t(`${error}.title`)} description={t(`${error}.description`)}>
      <Suspense key={sort === "new-users" ? `${sort}:${window}` : scope.kind === "videos" ? `${sort}:${scope.source}` : sort} fallback={<FeedSkeleton scope={scope} />}>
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
  );
}

/**
 * The first page of a public feed. A community's or topic's New paints from the mirror at once;
 * when the mirror holds less than a page, the next page (from the chain) is read now but not
 * awaited, and streams into the list behind its own boundary (`PostFeed`'s `continuation`).
 */
async function FirstPage({ sort, scope }: { sort: PostSort; scope: PostScope }) {
  const [page, pinned] = await Promise.all([
    getPostFeed(sort, null, scope),
    scope.kind === "community" && sort === "hot" ? getPinnedPosts(scope.name).catch(() => []) : [],
  ]);
  const short = sort === "new" && continuesOnChain(scope) && page.posts.length < POST_PAGE_SIZE && page.nextCursor !== null && isChainCursor(page.nextCursor);
  const continuation = short && page.nextCursor ? getPostFeed(sort, page.nextCursor, scope).catch(() => null) : undefined;
  return (
    <PostFeed
      key={scope.kind === "videos" ? `${sort}:${scope.source}` : sort}
      sort={sort}
      scope={scope}
      initialPage={page}
      pinned={pinned}
      continuation={continuation}
    />
  );
}

/** New users (home only) is public and cached: the posts of the window (its choice is a tab row above, `FeedTabRows`). */
async function NewUsersFirstPage({ window }: { window: NewUsersWindow }) {
  const page = await getNewUsersFeed(window, null);
  return <NewUsersPosts key={window} window={window} initialPage={page} />;
}

/** Following (home only) is per user: read with the session at request time, never from a shared cache. */
async function FollowingFirstPage() {
  const result = await getFollowingFeed(null);
  const reason = followingEmptyReason(result);
  const notice = result.status === "ok" && result.degraded ? <DegradedNotice area="following" degraded={result.degraded} /> : null;
  // Refused now: the notice alone (an empty state would claim there is nothing to show).
  if (result.status === "ok" && result.degraded === "refused") return notice;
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

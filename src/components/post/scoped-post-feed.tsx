import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ErrorBoundary } from "@/components/ui/error-state";
import { parsePostSort, type PostScope, type PostSort } from "@/domain/post/post";
import { getPinnedPosts, getPostFeed } from "@/domain/post/post.data";

import { PostFeed } from "./post-feed";
import { PostFeedSkeleton } from "./post-feed-skeleton";
import { PostSortTabs } from "./post-sort-tabs";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The ONE composition of a posts feed on a page: Hot / New tabs and the feed, for any scope (home,
 * a community, a topic). The sort comes from the URL, so it streams in behind Suspense: before it
 * is known the tabs show with none selected over the skeleton. A community's Hot feed starts with
 * its pinned posts; failing to read them never fails the feed.
 */
export function ScopedPostFeed({ scope, searchParams }: { scope: PostScope; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<FeedFallback scope={scope} />}>
      <SortedFeed scope={scope} searchParams={searchParams} />
    </Suspense>
  );
}

function SortTabsRow({ sort, scope }: { sort: PostSort | null; scope: PostScope }) {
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
  const sort = parsePostSort((await searchParams).sort);
  return (
    <>
      <SortTabsRow sort={sort} scope={scope} />
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense key={sort} fallback={<PostFeedSkeleton />}>
          <FirstPage sort={sort} scope={scope} />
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

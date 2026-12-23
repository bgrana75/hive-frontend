import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PopularCommunities } from "@/components/community/popular-communities";
import { PopularCommunitiesSkeleton } from "@/components/community/popular-communities-skeleton";
import { LikesExplainer } from "@/components/like/likes-explainer";
import { FollowingFeedEmpty } from "@/components/post/following-feed-empty";
import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { PostSortTabs } from "@/components/post/post-sort-tabs";
import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { getPopularCommunities } from "@/domain/community/community.data";
import { followingEmptyReason } from "@/domain/feed/following";
import { getFollowingFeed } from "@/domain/feed/following.data";
import { parseHomeFeed, type PostSort } from "@/domain/post/post";
import { getPostFeed } from "@/domain/post/post.data";

/**
 * The Posts home feed. The shell, heading and sidebar frame are static and paint at once; the
 * sort (a search param) and the feed stream in behind Suspense, so the page never waits for the
 * database to show something.
 */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const t = await getTranslations("Feed");
  return (
    <PageLayout aside={<HomeSidebar />}>
      <h1 className="sr-only">{t("heading")}</h1>
      <Suspense fallback={<FeedFallback />}>
        <SortedFeed searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

/** Before the sort is known: the tabs with none selected, and the feed skeleton. */
function FeedFallback() {
  return (
    <>
      <div className="px-3 pt-2.5 sm:p-0">
        <PostSortTabs sort={null} />
      </div>
      <PostFeedSkeleton />
    </>
  );
}

async function SortedFeed({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const t = await getTranslations("Feed");
  const sort = parseHomeFeed((await searchParams).sort);
  return (
    <>
      <div className="px-3 pt-2.5 sm:p-0">
        <PostSortTabs sort={sort} />
      </div>
      {sort === "following" ? (
        <ErrorBoundary title={t("following.error.title")} description={t("following.error.description")}>
          <Suspense key={sort} fallback={<PostFeedSkeleton />}>
            <FollowingFirstPage />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense key={sort} fallback={<PostFeedSkeleton />}>
            <FirstPage sort={sort} />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}

async function FirstPage({ sort }: { sort: PostSort }) {
  const page = await getPostFeed(sort, null);
  return <PostFeed key={sort} sort={sort} initialPage={page} />;
}

/** Following is per user: read with the session at request time, never from a shared cache. */
async function FollowingFirstPage() {
  const result = await getFollowingFeed(null);
  const reason = followingEmptyReason(result);
  if (result.status === "ok" && reason === null) {
    return <PostFeed key="following" sort="following" initialPage={result.page} />;
  }
  return (
    <div className="px-3 sm:px-0">
      <FollowingFeedEmpty reason={reason ?? "no-posts"} />
    </div>
  );
}

async function HomeSidebar() {
  const t = await getTranslations("Sidebar");
  return (
    <>
      <ErrorBoundary title={t("communitiesError")}>
        <Suspense fallback={<PopularCommunitiesSkeleton />}>
          <PopularCommunitiesBox />
        </Suspense>
      </ErrorBoundary>
      <LikesExplainer />
    </>
  );
}

async function PopularCommunitiesBox() {
  return <PopularCommunities communities={await getPopularCommunities()} />;
}

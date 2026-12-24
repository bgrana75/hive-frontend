import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { CommunityRowsSkeleton } from "@/components/community/community-skeletons";
import { RememberedPlace } from "@/components/list/remembered-place";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import {
  CommunitiesSection,
  CommunityResults,
  NoSearchResults,
  PeopleResults,
  PeopleSection,
  PostResults,
  PostsSection,
  SearchFootnote,
  SearchJump,
  SearchRateLimited,
  SearchStart,
  SearchTooShort,
  SnapResults,
  SnapsSection,
  TopicResults,
  TopicsSection,
} from "@/components/search/search-results";
import { SearchHeader } from "@/components/search/search-header";
import { SearchSortTabs } from "@/components/search/search-tabs";
import { PageLayout } from "@/components/shell/page-layout";
import { SnapTimelineSkeleton } from "@/components/snap/snap-timeline-skeleton";
import { ErrorBoundary, ErrorState } from "@/components/ui/error-state";
import { SITE } from "@/config/site";
import {
  directJumpOf,
  parseSearchPage,
  parseSearchSort,
  parseSearchType,
  searchQueryOf,
  type SearchSort,
  type SearchType,
} from "@/domain/search/search";
import {
  allowSearch,
  searchAllSection,
  searchCommunities,
  searchPeople,
  searchPosts,
  searchSnaps,
  searchTopics,
} from "@/domain/search/search.data";

type Props = PageProps<"/[locale]/search">;

/**
 * Search results (`/search?q=…&type=…&sort=…&page=…`): the query, the result tabs (All, Posts,
 * Snaps, Communities, People, Topics), Relevant / Newest on Posts and Snaps, and the results in the
 * shared cards and rows, paged in the URL so a search can be shared. Never indexed. The frame
 * paints at once; the parameters and results stream in. Going back to a results page lands on the
 * card the reader left (`RememberedPlace`), as on every list. Every results view has its loading,
 * empty and error state; a requester over the search limit sees that instead of results.
 */
export default function SearchPage({ searchParams }: Props) {
  return (
    <PageLayout>
      <Suspense fallback={<SearchHeader query="" type={null} />}>
        <SearchView searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

async function SearchView({ searchParams }: Pick<Props, "searchParams">) {
  const params = await searchParams;
  const query = searchQueryOf(params.q);
  const type = parseSearchType(params.type);
  if (query.status === "empty") {
    return (
      <>
        <SearchHeader query="" type={null} />
        <SearchStart />
      </>
    );
  }
  if (query.status === "too-short") {
    return (
      <>
        <SearchHeader query={query.text} type={null} />
        <SearchTooShort />
      </>
    );
  }
  const jump = directJumpOf(query.text);
  return (
    <>
      <SearchHeader query={query.text} type={type} />
      {jump ? <SearchJump jump={jump} /> : null}
      <Suspense key={`${type}:${params.sort}:${params.page}`} fallback={<ResultsSkeleton type={type} />}>
        <Results text={query.text} type={type} sort={parseSearchSort(params.sort)} page={parseSearchPage(params.page)} />
      </Suspense>
      <SearchFootnote />
    </>
  );
}

async function ResultsSkeleton({ type }: { type: SearchType }) {
  const t = await getTranslations("Search");
  if (type === "snaps") return <SnapTimelineSkeleton />;
  if (type === "communities" || type === "people" || type === "topics") return <CommunityRowsSkeleton label={t("loading")} />;
  return <PostFeedSkeleton />;
}

/**
 * Counts the search against the requester's limit, then shows the tab. Nothing here throws past
 * the page: a limit that cannot be checked, or a tab whose source fails (the posts and snaps tabs
 * before the search column exists), shows the error state in place of the results.
 */
async function Results({ text, type, sort, page }: { text: string; type: SearchType; sort: SearchSort; page: number }) {
  const t = await getTranslations("Search");
  const allowed = await allowSearch("search").catch(() => null);
  if (allowed === null) {
    return (
      <div className="px-3 sm:px-0">
        <ErrorState title={t("error.title")} description={t("error.description")} />
      </div>
    );
  }
  if (!allowed) return <SearchRateLimited />;
  return (
    <>
      {type === "posts" || type === "snaps" ? (
        <div className="px-3 sm:px-0">
          <SearchSortTabs query={text} type={type} sort={sort} />
        </div>
      ) : null}
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <TabResults text={text} type={type} sort={sort} page={page} />
      </ErrorBoundary>
      <RememberedPlace listKey="search" />
    </>
  );
}

/** One tab's results; throws when its source fails (the ErrorBoundary above shows the error). */
async function TabResults({ text, type, sort, page }: { text: string; type: SearchType; sort: SearchSort; page: number }) {
  switch (type) {
    case "all":
      return <AllResults text={text} />;
    case "posts":
      return <PostResults page={await searchPosts(text, sort, page)} query={text} sort={sort} />;
    case "snaps":
      return <SnapResults page={await searchSnaps(text, sort, page)} query={text} sort={sort} />;
    case "communities":
      return <CommunityResults page={await searchCommunities(text, page)} query={text} />;
    case "people":
      return <PeopleResults page={await searchPeople(text, page)} query={text} />;
    case "topics":
      return <TopicResults page={await searchTopics(text, page)} query={text} />;
  }
}

/**
 * The All tab: the first few of each kind, read together. A kind that fails shows its own error in
 * place and never hides the others; when every kind is empty, one "Nothing matches".
 */
async function AllResults({ text }: { text: string }) {
  const t = await getTranslations("Search");
  const [posts, snaps, communities, people, topics] = await Promise.allSettled([
    searchAllSection.posts(text),
    searchAllSection.snaps(text),
    searchAllSection.communities(text),
    searchAllSection.people(text),
    searchAllSection.topics(text),
  ]);
  const settled = [posts, snaps, communities, people, topics];
  if (settled.every((result) => result.status === "fulfilled" && result.value.items.length === 0)) {
    return <NoSearchResults type="all" query={text} />;
  }
  const failed = (kind: "posts" | "snaps" | "communities" | "people" | "topics") => (
    <div className="px-3 sm:px-0">
      <ErrorState title={t("sectionError", { section: t(`tabs.${kind}`) })} description={t("error.description")} />
    </div>
  );
  return (
    <>
      {communities.status === "fulfilled" ? <CommunitiesSection page={communities.value} query={text} /> : failed("communities")}
      {people.status === "fulfilled" ? <PeopleSection page={people.value} query={text} /> : failed("people")}
      {posts.status === "fulfilled" ? <PostsSection page={posts.value} query={text} /> : failed("posts")}
      {snaps.status === "fulfilled" ? <SnapsSection page={snaps.value} query={text} /> : failed("snaps")}
      {topics.status === "fulfilled" ? <TopicsSection page={topics.value} query={text} /> : failed("topics")}
    </>
  );
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = await getTranslations("Search");
  const query = searchQueryOf((await searchParams).q);
  return {
    title: query.status === "ok" ? t("metaTitle", { query: query.text }) : t("title"),
    description: t("description", { siteName: SITE.name }),
    robots: { index: false, follow: false },
  };
}

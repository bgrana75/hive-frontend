import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import {
  CommunitiesSection,
  NoSearchResults,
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
  TopicsSection,
} from "@/components/search/search-results";
import { SearchHeader } from "@/components/search/search-header";
import { SearchSortTabs } from "@/components/search/search-tabs";
import { AppShell } from "@/components/shell/app-shell";
import { PageLayout } from "@/components/shell/page-layout";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { Spinner } from "@/components/ui/spinner";
import { directJumpOf, SEARCH_ALL_LIMITS, type SearchPage } from "@/domain/search/search";
import { getPostFeed } from "@/domain/post/post.data";
import { searchCommunities, searchPeople, searchTopics } from "@/domain/search/search.data";
import { getSnapTimeline } from "@/domain/snap/snap.data";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

const VIEWS = ["all", "posts", "snaps", "jump", "no-results", "error", "rate-limited", "start", "too-short"] as const;
type View = (typeof VIEWS)[number];

/**
 * The search results page's states, in the site shell, for checks before the search column exists
 * on the live database (`?view=…`). Posts and snaps: the newest posts and snaps of the mirror stand
 * in for results (the same cards and pages the real tabs render); communities, people and topics
 * are the real searches for the demo query.
 */
export default function SearchDemoPage({ searchParams }: PageProps<"/[locale]/dev/ui/search">) {
  return (
    <AppShell>
      <PageLayout>
        <Suspense fallback={<Spinner />}>
          <Demo searchParams={searchParams} />
        </Suspense>
      </PageLayout>
    </AppShell>
  );
}

async function Demo({ searchParams }: Pick<PageProps<"/[locale]/dev/ui/search">, "searchParams">) {
  const t = await getTranslations("DevUi.searchDemo");
  const params = await searchParams;
  const view: View = VIEWS.find((candidate) => candidate === params.view) ?? "all";
  const query = typeof params.q === "string" && params.q.trim() ? params.q.trim() : t("query");
  return (
    <>
      <nav aria-label={t("views")} className="flex flex-wrap gap-1.5 px-3 sm:px-0">
        {VIEWS.map((name) => (
          <Badge key={name} variant={name === view ? "primary" : "outline"} size="md" render={<Link href={`/dev/ui/search?view=${name}`} />}>
            {name}
          </Badge>
        ))}
      </nav>
      <p className="px-3 text-xs text-muted-foreground sm:px-0">{t("note")}</p>
      <DemoView view={view} query={query} />
    </>
  );
}

async function DemoView({ view, query }: { view: View; query: string }) {
  const s = await getTranslations("Search");
  switch (view) {
    case "start":
      return (
        <>
          <SearchHeader query="" type={null} />
          <SearchStart />
        </>
      );
    case "too-short":
      return (
        <>
          <SearchHeader query="p" type={null} />
          <SearchTooShort />
        </>
      );
    case "rate-limited":
      return (
        <>
          <SearchHeader query={query} type="all" />
          <SearchRateLimited />
        </>
      );
    case "error":
      return (
        <>
          <SearchHeader query={query} type="posts" />
          <div className="px-3 sm:px-0">
            <ErrorState title={s("error.title")} description={s("error.description")} />
          </div>
        </>
      );
    case "no-results":
      return (
        <>
          <SearchHeader query="zzqxv" type="posts" />
          <NoSearchResults type="posts" query="zzqxv" />
          <SearchFootnote />
        </>
      );
    case "jump": {
      const jump = directJumpOf("@erikah");
      return (
        <>
          <SearchHeader query="@erikah" type="all" />
          {jump ? <SearchJump jump={jump} /> : null}
          <PeopleSection page={await searchPeople("erikah", 1, SEARCH_ALL_LIMITS.people)} query="@erikah" />
        </>
      );
    }
    case "posts": {
      const feed = await getPostFeed("new", null);
      const page: SearchPage<(typeof feed.posts)[number]> = { items: feed.posts, page: 1, hasNext: true, asOf: feed.asOf };
      return (
        <>
          <SearchHeader query={query} type="posts" />
          <div className="px-3 sm:px-0">
            <SearchSortTabs query={query} type="posts" sort="relevant" />
          </div>
          <PostResults page={page} query={query} sort="relevant" />
          <SearchFootnote />
        </>
      );
    }
    case "snaps": {
      const timeline = await getSnapTimeline(null);
      const page = { items: timeline.snaps, page: 2, hasNext: true, asOf: timeline.asOf };
      return (
        <>
          <SearchHeader query={query} type="snaps" />
          <div className="px-3 sm:px-0">
            <SearchSortTabs query={query} type="snaps" sort="newest" />
          </div>
          <SnapResults page={page} query={query} sort="newest" />
          <SearchFootnote />
        </>
      );
    }
    case "all": {
      const [feed, timeline, communities, people, topics] = await Promise.all([
        getPostFeed("new", null),
        getSnapTimeline(null),
        searchCommunities(query, 1, SEARCH_ALL_LIMITS.communities),
        searchPeople(query, 1, SEARCH_ALL_LIMITS.people),
        searchTopics(query, 1, SEARCH_ALL_LIMITS.topics),
      ]);
      return (
        <>
          <SearchHeader query={query} type="all" />
          <CommunitiesSection page={communities} query={query} />
          <PeopleSection page={people} query={query} />
          <PostsSection page={{ items: feed.posts.slice(0, SEARCH_ALL_LIMITS.posts), page: 1, hasNext: true, asOf: feed.asOf }} query={query} />
          <SnapsSection page={{ items: timeline.snaps.slice(0, SEARCH_ALL_LIMITS.snaps), page: 1, hasNext: true, asOf: timeline.asOf }} query={query} />
          <TopicsSection page={topics} query={query} />
          <SearchFootnote />
        </>
      );
    }
  }
}

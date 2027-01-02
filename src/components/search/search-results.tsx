import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CommunityRows } from "@/components/community/community-row";
import { PostCard } from "@/components/post/post-card";
import { FeedSourceProvider } from "@/components/reading/feed-source";
import { SnapCard } from "@/components/snap/snap-card";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { SnapList } from "@/components/snap/snap-list";
import { TopicRows } from "@/components/topic/topic-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { ErrorState } from "@/components/ui/error-state";
import { ChevronRightIcon, CommunitiesIcon, ExternalLinkIcon, ProfileIcon, SearchIcon, TopicIcon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { UserRows } from "@/components/user/user-row";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import { RETENTION_DAYS } from "@/domain/ingest/ingest";
import {
  SEARCH_QUERY_MIN_LENGTH,
  type CommunitySearchPage,
  type DirectJump,
  type PeopleSearchPage,
  type PostSearchPage,
  type SearchSort,
  type SearchType,
  type SnapSearchPage,
  type TopicSearchPage,
} from "@/domain/search/search";

/**
 * The search results page's views. Presentational: each takes a page DTO from the search DAL (or
 * fixtures on /dev/ui) and composes the shared cards and rows; nothing here reads data. The query
 * is always rendered as text through the messages, never as HTML.
 */

/** Where a tab's pages link: the same query, tab and sort. */
type PageLinks = { query: string; type: Exclude<SearchType, "all">; sort?: SearchSort };

function SearchPagination({ query, type, sort, page, hasNext }: PageLinks & { page: number; hasNext: boolean }) {
  const t = useTranslations("Search");
  if (page === 1 && !hasNext) return null;
  return (
    <div className="px-3 sm:px-0">
      <Pagination
        previousHref={page > 1 ? routes.search(query, { type, sort, page: page - 1 }) : undefined}
        nextHref={hasNext ? routes.search(query, { type, sort, page: page + 1 }) : undefined}
        status={t("page", { page })}
      />
    </div>
  );
}

/** Nothing on this tab matches: says what was searched and how far back. */
export function NoSearchResults({ type, query }: { type: SearchType; query: string }) {
  const t = useTranslations("Search.noResults");
  return (
    <div className="px-3 sm:px-0">
      <EmptyState icon={SearchIcon} title={t(`${type}.title`, { query })} description={t(`${type}.description`, { days: RETENTION_DAYS })} />
    </div>
  );
}

export function PostResults({ page, query, sort }: { page: PostSearchPage; query: string; sort: SearchSort }) {
  if (page.items.length === 0) return <NoSearchResults type="posts" query={query} />;
  return (
    <>
      <FeedSourceProvider source="search">
        <div className="flex flex-col gap-2 sm:gap-3.5">
          {page.items.map((post, index) => (
            <PostCard key={post.id} post={post} reference={page.asOf} eagerImage={page.page === 1 && index < 2} />
          ))}
        </div>
      </FeedSourceProvider>
      <SearchPagination query={query} type="posts" sort={sort} page={page.page} hasNext={page.hasNext} />
    </>
  );
}

export function SnapResults({ page, query, sort }: { page: SnapSearchPage; query: string; sort: SearchSort }) {
  if (page.items.length === 0) return <NoSearchResults type="snaps" query={query} />;
  return (
    <>
      <div className="flex flex-col gap-2 sm:gap-3.5">
        <SnapList>
          {page.items.map((snap) => (
            <SnapCard key={snap.id} snap={snap} reference={page.asOf} />
          ))}
        </SnapList>
      </div>
      <SearchPagination query={query} type="snaps" sort={sort} page={page.page} hasNext={page.hasNext} />
    </>
  );
}

/** A list tab (communities, people, topics): one card of rows, then the pages. */
function ListResults({ title, type, query, page, hasNext, children }: PageLinks & { title: string; page: number; hasNext: boolean; children: ReactNode }) {
  return (
    <>
      <Card as="section" flushOnPhone aria-label={title}>
        {children}
      </Card>
      <SearchPagination query={query} type={type} page={page} hasNext={hasNext} />
    </>
  );
}

export function CommunityResults({ page, query }: { page: CommunitySearchPage; query: string }) {
  const t = useTranslations("Search.tabs");
  if (page.items.length === 0) return <NoSearchResults type="communities" query={query} />;
  return (
    <ListResults title={t("communities")} type="communities" query={query} page={page.page} hasNext={page.hasNext}>
      <CommunityRows communities={page.items} />
    </ListResults>
  );
}

export function PeopleResults({ page, query }: { page: PeopleSearchPage; query: string }) {
  const t = useTranslations("Search.tabs");
  if (page.degraded) return <DegradedNotice area="archive" degraded={page.degraded} />;
  if (page.items.length === 0) return <NoSearchResults type="people" query={query} />;
  return (
    <ListResults title={t("people")} type="people" query={query} page={page.page} hasNext={page.hasNext}>
      <UserRows users={page.items} />
    </ListResults>
  );
}

export function TopicResults({ page, query }: { page: TopicSearchPage; query: string }) {
  const t = useTranslations("Search.tabs");
  if (page.items.length === 0) return <NoSearchResults type="topics" query={query} />;
  return (
    <ListResults title={t("topics")} type="topics" query={query} page={page.page} hasNext={page.hasNext}>
      <TopicRows topics={page.items} />
    </ListResults>
  );
}

// ---------------------------------------------------------------------------------------------
// The "All" tab: a few of each kind, each with "See all"

/** One kind on the All tab: its heading and "See all" (to its tab), then its results. Renders nothing when `empty`. */
export function SearchAllSection({ type, query, empty, children }: { type: Exclude<SearchType, "all">; query: string; empty: boolean; children: ReactNode }) {
  const t = useTranslations("Search");
  if (empty) return null;
  const title = t(`tabs.${type}`);
  const heading = (
    <div className="flex items-baseline justify-between gap-3">
      <CardTitle id={`search-${type}`}>{title}</CardTitle>
      <Link
        href={routes.search(query, { type })}
        aria-label={t("seeAllLabel", { section: title })}
        className="focus-ring inline-flex shrink-0 items-center gap-0.5 rounded-sm text-[13px] font-semibold text-muted-foreground hover:text-foreground"
      >
        {t("seeAll")}
        <ChevronRightIcon aria-hidden className="size-4" />
      </Link>
    </div>
  );
  // Cards (posts, snaps) stand on their own under a heading; rows sit in one card.
  if (type === "posts" || type === "snaps") {
    return (
      <section aria-labelledby={`search-${type}`} className="flex flex-col gap-2 sm:gap-3">
        <div className="px-3 sm:px-1">{heading}</div>
        {children}
      </section>
    );
  }
  return (
    <Card as="section" flushOnPhone aria-labelledby={`search-${type}`}>
      {heading}
      {children}
    </Card>
  );
}

export function PostsSection({ page, query }: { page: PostSearchPage; query: string }) {
  return (
    <SearchAllSection type="posts" query={query} empty={page.items.length === 0}>
      <FeedSourceProvider source="search">
        <div className="flex flex-col gap-2 sm:gap-3.5">
          {page.items.map((post) => (
            <PostCard key={post.id} post={post} reference={page.asOf} />
          ))}
        </div>
      </FeedSourceProvider>
    </SearchAllSection>
  );
}

export function SnapsSection({ page, query }: { page: SnapSearchPage; query: string }) {
  return (
    <SearchAllSection type="snaps" query={query} empty={page.items.length === 0}>
      <div className="flex flex-col gap-2 sm:gap-3.5">
        <SnapList>
          {page.items.map((snap) => (
            <SnapCard key={snap.id} snap={snap} reference={page.asOf} />
          ))}
        </SnapList>
      </div>
    </SearchAllSection>
  );
}

export function CommunitiesSection({ page, query }: { page: CommunitySearchPage; query: string }) {
  return (
    <SearchAllSection type="communities" query={query} empty={page.items.length === 0}>
      <CommunityRows communities={page.items} />
    </SearchAllSection>
  );
}

export function PeopleSection({ page, query }: { page: PeopleSearchPage; query: string }) {
  return (
    <SearchAllSection type="people" query={query} empty={page.items.length === 0}>
      <UserRows users={page.items} />
    </SearchAllSection>
  );
}

export function TopicsSection({ page, query }: { page: TopicSearchPage; query: string }) {
  return (
    <SearchAllSection type="topics" query={query} empty={page.items.length === 0}>
      <TopicRows topics={page.items} />
    </SearchAllSection>
  );
}

// ---------------------------------------------------------------------------------------------
// Around the results

const JUMP_ICON = { profile: ProfileIcon, topic: TopicIcon, community: CommunitiesIcon, url: ExternalLinkIcon } as const;

/** The page a query names (`directJumpOf`), offered first: "Go to @alice". */
export function SearchJump({ jump }: { jump: DirectJump }) {
  const t = useTranslations("Search.jump");
  const Icon = JUMP_ICON[jump.kind];
  const label =
    jump.kind === "profile"
      ? t("profile", { account: jump.account })
      : jump.kind === "topic"
        ? t("topic", { tag: jump.tag })
        : jump.kind === "community"
          ? t("community", { name: jump.name })
          : t("url", { siteName: SITE.name });
  return (
    <div className="px-3 sm:px-0">
      <Button variant="secondary" nativeButton={false} render={<Link href={jump.path} />}>
        <Icon />
        {label}
      </Button>
    </div>
  );
}

/** Under the results: how far back posts and snaps go, and the query syntax. */
export function SearchFootnote() {
  const t = useTranslations("Search");
  return <p className="px-3 text-center text-xs text-muted-foreground sm:px-0">{t("recentNote", { days: RETENTION_DAYS })}</p>;
}

/** No query yet: what search covers and the shortcuts. */
export function SearchStart() {
  const t = useTranslations("Search.start");
  return (
    <div className="px-3 sm:px-0">
      <EmptyState icon={SearchIcon} title={t("title", { siteName: SITE.name })} description={t("description", { days: RETENTION_DAYS })} />
    </div>
  );
}

/** A query below the minimum length. */
export function SearchTooShort() {
  const t = useTranslations("Search.tooShort");
  return (
    <div className="px-3 sm:px-0">
      <EmptyState icon={SearchIcon} title={t("title")} description={t("description", { min: SEARCH_QUERY_MIN_LENGTH })} />
    </div>
  );
}

/** Over the per-account or per-IP search limit. */
export function SearchRateLimited() {
  const t = useTranslations("Search.rateLimited");
  return (
    <div className="px-3 sm:px-0">
      <ErrorState title={t("title")} description={t("description")} />
    </div>
  );
}

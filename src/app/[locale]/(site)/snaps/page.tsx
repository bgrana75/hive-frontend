import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cache, Suspense, type ReactNode } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { QueryBoundary } from "@/components/shell/query-boundary";
import { SnapComposeCommunity, SnapComposeProvider } from "@/components/snap/snap-compose-provider";
import { NewSnapButton, SnapComposer } from "@/components/snap/snap-composer";
import { SnapFilters } from "@/components/snap/snap-filters";
import { SnapTimeline } from "@/components/snap/snap-timeline";
import { SnapTimelineSkeleton } from "@/components/snap/snap-timeline-skeleton";
import { SnapsAbout } from "@/components/snap/snaps-about";
import { ErrorBoundary } from "@/components/ui/error-state";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { routes } from "@/config/routes";
import { toCommunityRef, type CommunityRef } from "@/domain/community/community";
import { getCommunity } from "@/domain/community/community.data";
import { parseSnapFilter, snapTimelineUrl, type SnapComposeTarget } from "@/domain/snap/snap";
import { getSnapCommunities, getSnapComposeTarget, getSnapTimeline } from "@/domain/snap/snap.data";

type Props = PageProps<"/[locale]/snaps">;

/**
 * The Snaps timeline (docs/mockups/snaps.light.dc.html, mobile-snaps.night.dc.html): the composer,
 * the order and the filters (app, community: `?app=…&community=…`), one chronological timeline
 * across every microblog app, and the sidebar. The frame and the composer paint at once; the
 * filters and the first page (our mirror) stream in, each behind its own boundary (a new filter
 * swaps only the timeline to its skeleton), and the compose target (the container's newest post,
 * HafSQL) reaches the composer on its own.
 */
export default async function SnapsPage({ searchParams }: Props) {
  const t = await getTranslations("Snaps");
  // Posting is off (the composer says so) when the target cannot be read. It streams to the
  // composer on its own (HafSQL), so the timeline (our mirror) never waits for it.
  const target = getSnapComposeTarget().catch(() => null);
  return (
    <PageLayout aside={<SnapsAbout />} section="snaps">
      <h1 className="sr-only">{t("heading")}</h1>
      <ComposeFrame target={target}>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense fallback={<OrderTabs />}>
            <Filters searchParams={searchParams} />
          </Suspense>
          <QueryBoundary params={SNAP_FILTER_QUERY} fallback={<SnapTimelineSkeleton />}>
            <FilteredTimeline searchParams={searchParams} />
          </QueryBoundary>
        </ErrorBoundary>
      </ComposeFrame>
    </PageLayout>
  );
}

/**
 * The timeline's order. Only Latest for now: "For you" needs the recommender (docs/RECOMMENDER.md
 * §8) and "Following" is a later task, so neither is offered as an empty tab.
 */
async function OrderTabs({ children }: { children?: ReactNode }) {
  const t = await getTranslations("Snaps");
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 sm:p-0">
      <Tabs value="latest">
        <TabsList aria-label={t("orderLabel")}>
          <TabsTrigger value="latest" tone="section">
            {t("latest")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {children}
    </div>
  );
}

/** The composer and the phone's "New snap" button around the timeline, sharing its writing state. */
function ComposeFrame({ target, children }: { target: Promise<SnapComposeTarget | null>; children: ReactNode }) {
  return (
    <SnapComposeProvider target={target}>
      <SnapComposer />
      {children}
      <NewSnapButton />
    </SnapComposeProvider>
  );
}

/** The query parameters that choose the timeline (`snapTimelineUrl`). */
const SNAP_FILTER_QUERY = ["app", "community"] as const;

/**
 * The order and the filters for the URL's filter. Outside the timeline's QueryBoundary, so a new
 * filter keeps them on screen (the controls show the choice at once) while the timeline below
 * shows its skeleton.
 */
async function Filters({ searchParams }: Pick<Props, "searchParams">) {
  const filter = parseSnapFilter(await searchParams);
  const [community, withSnaps] = await Promise.all([
    communityOf(filter.community),
    // Suggestions are a nicety: without them the picker still searches.
    getSnapCommunities().catch(() => []),
  ]);
  return (
    <>
      <OrderTabs>
        <SnapFilters filter={filter} community={community} withSnaps={withSnaps} />
      </OrderTabs>
      <SnapComposeCommunity community={community ? toCommunityRef(community.name, community.title) : null} />
    </>
  );
}

/** The first page for the URL's filter; a new filter remounts the timeline. */
async function FilteredTimeline({ searchParams }: Pick<Props, "searchParams">) {
  const filter = parseSnapFilter(await searchParams);
  const [page, community] = await Promise.all([getSnapTimeline(null, filter), communityOf(filter.community)]);
  return <SnapTimeline key={snapTimelineUrl(filter)} initialPage={page} filter={filter} communityTitle={community?.title ?? null} />;
}

/** The filtered community with its title (the name alone when it is not in our community mirror); one read per request. */
const communityOf = cache(async (name: string | null): Promise<CommunityRef | null> => {
  if (name === null) return null;
  const detail = await getCommunity(name).catch(() => null);
  return detail ?? toCommunityRef(name, null);
});

/** Filters (`?app=`, `?community=`) show part of the timeline: every form is canonical to `/snaps` (docs/SEO.md). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Snaps");
  return { title: t("heading"), description: t("description"), alternates: await seoAlternates(routes.snaps(), "localised") };
}

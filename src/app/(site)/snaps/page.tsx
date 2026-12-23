import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { SnapComposeProvider } from "@/components/snap/snap-compose-provider";
import { NewSnapButton, SnapComposer } from "@/components/snap/snap-composer";
import { SnapFilters } from "@/components/snap/snap-filters";
import { SnapTimeline } from "@/components/snap/snap-timeline";
import { SnapTimelineSkeleton } from "@/components/snap/snap-timeline-skeleton";
import { SnapsAbout } from "@/components/snap/snaps-about";
import { ErrorBoundary } from "@/components/ui/error-state";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toCommunityRef, type CommunityRef } from "@/domain/community/community";
import { getCommunity } from "@/domain/community/community.data";
import { parseSnapFilter, snapTimelineUrl, type SnapComposeTarget, type SnapFilter } from "@/domain/snap/snap";
import { getSnapCommunities, getSnapComposeTarget, getSnapTimeline } from "@/domain/snap/snap.data";

type Props = PageProps<"/snaps">;

/**
 * The Snaps timeline (docs/mockups/snaps.light.dc.html, mobile-snaps.night.dc.html): the composer,
 * the order and the filters (app, community: `?app=…&community=…`), one chronological timeline
 * across every microblog app, and the sidebar. The frame paints at once; the compose target (the
 * container's newest post), the filters and the first page stream in.
 */
export default async function SnapsPage({ searchParams }: Props) {
  const t = await getTranslations("Snaps");
  return (
    <PageLayout aside={<SnapsAbout />}>
      <h1 className="sr-only">{t("heading")}</h1>
      <Suspense
        fallback={
          <ComposeFrame target={undefined}>
            <OrderTabs />
            <SnapTimelineSkeleton />
          </ComposeFrame>
        }
      >
        <WithComposeTarget>
          <ErrorBoundary title={t("error.title")} description={t("error.description")}>
            <Suspense
              fallback={
                <>
                  <OrderTabs />
                  <SnapTimelineSkeleton />
                </>
              }
            >
              <FilteredTimeline searchParams={searchParams} />
            </Suspense>
          </ErrorBoundary>
        </WithComposeTarget>
      </Suspense>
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
          <TabsTrigger value="latest">{t("latest")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {children}
    </div>
  );
}

/** The composer and the phone's "New snap" button around the timeline, sharing its writing state. */
function ComposeFrame({ target, children }: { target: SnapComposeTarget | null | undefined; children: ReactNode }) {
  return (
    <SnapComposeProvider target={target}>
      <SnapComposer />
      {children}
      <NewSnapButton />
    </SnapComposeProvider>
  );
}

async function WithComposeTarget({ children }: { children: ReactNode }) {
  // Posting is off (the composer says so) when the target cannot be read; the timeline still shows.
  const target = await getSnapComposeTarget().catch(() => null);
  return <ComposeFrame target={target}>{children}</ComposeFrame>;
}

/** The filters and the first page for the URL's filter; a new filter remounts the timeline. */
async function FilteredTimeline({ searchParams }: Pick<Props, "searchParams">) {
  const filter = parseSnapFilter(await searchParams);
  const [page, community, withSnaps] = await Promise.all([
    getSnapTimeline(null, filter),
    communityOf(filter),
    // Suggestions are a nicety: without them the picker still searches.
    getSnapCommunities().catch(() => []),
  ]);
  return (
    <>
      <OrderTabs>
        <SnapFilters filter={filter} community={community} withSnaps={withSnaps} />
      </OrderTabs>
      <SnapTimeline key={snapTimelineUrl(filter)} initialPage={page} filter={filter} communityTitle={community?.title ?? null} />
    </>
  );
}

/** The filtered community with its title (the name alone when it is not in our community mirror). */
async function communityOf(filter: SnapFilter): Promise<CommunityRef | null> {
  if (filter.community === null) return null;
  const detail = await getCommunity(filter.community).catch(() => null);
  return detail ?? toCommunityRef(filter.community, null);
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = await getTranslations("Snaps");
  const filter = parseSnapFilter(await searchParams);
  return { title: t("heading"), description: t("description"), alternates: { canonical: snapTimelineUrl(filter) } };
}

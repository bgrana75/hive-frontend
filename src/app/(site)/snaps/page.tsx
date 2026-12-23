import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { SnapComposeProvider } from "@/components/snap/snap-compose-provider";
import { NewSnapButton, SnapComposer } from "@/components/snap/snap-composer";
import { SnapTimeline } from "@/components/snap/snap-timeline";
import { SnapTimelineSkeleton } from "@/components/snap/snap-timeline-skeleton";
import { SnapsAbout } from "@/components/snap/snaps-about";
import { ErrorBoundary } from "@/components/ui/error-state";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import type { SnapComposeTarget } from "@/domain/snap/snap";
import { getSnapComposeTarget, getSnapTimeline } from "@/domain/snap/snap.data";

/**
 * The Snaps timeline (docs/mockups/snaps.light.dc.html, mobile-snaps.night.dc.html): the composer,
 * the order, one chronological timeline across every microblog app, and the sidebar. The frame
 * paints at once; the compose target (the container's newest post) and the first page stream in.
 */
export default async function SnapsPage() {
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
          <OrderTabs />
          <ErrorBoundary title={t("error.title")} description={t("error.description")}>
            <Suspense fallback={<SnapTimelineSkeleton />}>
              <FirstPage />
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
async function OrderTabs() {
  const t = await getTranslations("Snaps");
  return (
    <div className="px-3 pt-2.5 sm:p-0">
      <Tabs value="latest">
        <TabsList aria-label={t("orderLabel")}>
          <TabsTrigger value="latest">{t("latest")}</TabsTrigger>
        </TabsList>
      </Tabs>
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

async function FirstPage() {
  return <SnapTimeline initialPage={await getSnapTimeline(null)} />;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Snaps");
  return { title: t("heading"), description: t("description"), alternates: { canonical: routes.snaps() } };
}

import type { Metadata } from "next";

import { AppShell } from "@/components/shell/app-shell";
import { PageLayout } from "@/components/shell/page-layout";
import { ShortsFeed } from "@/components/video/shorts-feed";
import { ShortsViewHead } from "@/components/video/video-view-tabs";

import { SHORTS_SAMPLE_PAGE } from "../shorts-sample";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The Shorts view as `/videos/shorts` composes it, over six recorded real shorts instead of our
 * database: the layout, players, keys and snapping can be checked anywhere.
 */
export default function ShortsDemoPage() {
  return (
    <AppShell>
      <PageLayout wide section="videos">
        <ShortsViewHead />
        <ShortsFeed initialPage={SHORTS_SAMPLE_PAGE} personal={false} />
      </PageLayout>
    </AppShell>
  );
}

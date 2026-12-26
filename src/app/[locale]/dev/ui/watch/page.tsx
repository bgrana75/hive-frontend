import type { Metadata } from "next";

import { PostPageHeader } from "@/components/post/post-page-header";
import { PostWatch } from "@/components/post/post-watch";
import { AppShell } from "@/components/shell/app-shell";
import { NavSection } from "@/components/shell/nav-location";
import { PageLayout } from "@/components/shell/page-layout";
import { MoreVideosList } from "@/components/video/more-videos";

import { VIDEO_SAMPLE_NOW, VIDEO_SAMPLES, WATCH_SAMPLE } from "../video-sample";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * A video post's watch page as the post page composes it (header, PostWatch, "More videos" in the
 * right column on wide screens and under the description below), over a recorded real post instead
 * of our database. The comments, which need Hive, are left out.
 */
export default function WatchDemoPage() {
  const watch = WATCH_SAMPLE.video;
  if (!watch) return null;
  const more = <MoreVideosList videos={VIDEO_SAMPLES.filter((post) => post.id !== WATCH_SAMPLE.id)} reference={VIDEO_SAMPLE_NOW} />;
  return (
    <AppShell>
      <PageLayout aside={more}>
        <NavSection section="videos" />
        <PostPageHeader community={WATCH_SAMPLE.community} rootUrl={null} />
        <PostWatch post={{ ...WATCH_SAMPLE, video: watch }} more={more} />
      </PageLayout>
    </AppShell>
  );
}

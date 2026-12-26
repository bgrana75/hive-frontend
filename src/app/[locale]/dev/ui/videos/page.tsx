import type { Metadata } from "next";

import { PostFeed } from "@/components/post/post-feed";
import { FeedTabRows } from "@/components/post/post-sort-tabs";
import { AppShell } from "@/components/shell/app-shell";
import { PageLayout } from "@/components/shell/page-layout";
import { VideoViewTabs } from "@/components/video/video-view-tabs";
import { VIDEO_POSTS } from "@/domain/post/post";

import { VIDEO_SAMPLE_NOW, VIDEO_SAMPLES } from "../video-sample";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The Videos view as `/videos` composes it (the control row, then the feed in its grid layout), over
 * nine recorded real video posts instead of our database.
 */
export default function VideosDemoPage() {
  return (
    <AppShell>
      <PageLayout wide section="videos">
        <FeedTabRows scope={VIDEO_POSTS} lead={<VideoViewTabs current="videos" />} />
        <PostFeed sort="hot" scope={VIDEO_POSTS} initialPage={{ posts: VIDEO_SAMPLES, nextCursor: null, asOf: VIDEO_SAMPLE_NOW }} />
      </PageLayout>
    </AppShell>
  );
}

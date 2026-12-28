import type { Metadata } from "next";
import { useTranslations } from "next-intl";

import { CommentList } from "@/components/comment/comment-thread";
import { PostDetail } from "@/components/post/post-detail";
import { PostPageHeader } from "@/components/post/post-page-header";
import { AppShell } from "@/components/shell/app-shell";
import { PageLayout } from "@/components/shell/page-layout";
import { renderBody } from "@/domain/content/content-renderer";
import type { PostDetail as PostDetailDto } from "@/domain/post/post";

import { LONG_COMMENT_SAMPLE, LONG_POST_SAMPLE, WRAPPED_POST_SAMPLE } from "../content-sample";
import { sampleThread } from "../thread-sample";
import { VIDEO_SAMPLE_NOW, WATCH_SAMPLE } from "../video-sample";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * A long post on its own page as the post page composes it (header, PostDetail) and a comment
 * thread under it, over fixture data instead of our database: the reading sizes (body, title,
 * headings, comments) can be checked anywhere. The body ends with a PeakD-style wrapped part
 * (WRAPPED_POST_SAMPLE), whose paragraphs sit inside a <div> and must read like the ones above.
 */
export default function PostDemoPage() {
  const s = useTranslations("DevUi.sample");
  const post: PostDetailDto = {
    ...WATCH_SAMPLE,
    id: 9500,
    title: s("postTitle"),
    video: null,
    bodyHtml: renderBody(`${LONG_POST_SAMPLE}\n\n${WRAPPED_POST_SAMPLE}`, { variant: "post" }),
    tags: WATCH_SAMPLE.tags.slice(1),
  };
  return (
    <AppShell>
      <PageLayout>
        <PostPageHeader community={post.community} rootUrl={null} />
        <PostDetail post={post} />
        <div data-demo="post-comments">
          <CommentList comments={sampleThread(s, VIDEO_SAMPLE_NOW, VIDEO_SAMPLE_NOW, LONG_COMMENT_SAMPLE)} reference={VIDEO_SAMPLE_NOW} />
        </div>
      </PageLayout>
    </AppShell>
  );
}

import { useTranslations } from "next-intl";

import { ContentHeader } from "@/components/content/content-header";
import { HiddenContent } from "@/components/content/hidden-content";
import { DoubleTapLike } from "@/components/like/double-tap-like";
import { ReadingTracker } from "@/components/reading/reading-tracker";
import { RenderedBody } from "@/components/content/rendered-body";
import { TopicTags } from "@/components/topic/topic-tags";
import { Card } from "@/components/ui/card";
import { InfoIcon } from "@/components/ui/icons";
import type { PostDetail as PostDetailDto } from "@/domain/post/post";

import { PostActions } from "./post-actions";
import { PostMeta } from "./post-meta";
import { PostOwnerActions } from "./post-owner-actions";
import { PageTitle } from "@/components/shell/page-title";

/** The id of the comment section, for the comment count link in the action row. */
export const COMMENTS_ID = "comments";

/**
 * A post on its own page (docs/mockups/post.light.dc.html): author, community or topic, and age;
 * Edit for its author; the title (the page's one h1); tags; the body; the action row; and, while the payout window is
 * open, what happens to the vote arrows. A hidden post (moderation, NSFW) shows its notice in
 * place of the body until the reader opens it. For a logged-in reader it reports the open and the
 * focused reading time (ReadingTracker; reading signals, docs/RECOMMENDER.md §12).
 */
export function PostDetail({ post }: { post: PostDetailDto }) {
  const t = useTranslations("Post");
  return (
    <Card as="article" padding="lg" flushOnPhone aria-labelledby="post-title" data-slot="post-detail">
      <ReadingTracker author={post.author.name} permlink={post.permlink} />
      <ContentHeader actions={<PostOwnerActions author={post.author.name} permlink={post.permlink} />}>
        <PostMeta post={post} reference={post.asOf} editedAt={post.editedAt} />
      </ContentHeader>
      <PageTitle id="post-title">
        {post.title}
      </PageTitle>
      <TopicTags tags={post.tags} />
      <div className="pt-1.5">
        <HiddenContent visibility={post.visibility} kind="post">
          {/* The lead picture: a double tap likes (a single tap on it does nothing; links and video facades keep theirs). */}
          <DoubleTapLike target={{ author: post.author.name, permlink: post.permlink }} count={post.likeCount} surface="lead-image">
            <RenderedBody html={post.bodyHtml} variant="post" />
          </DoubleTapLike>
        </HiddenContent>
      </div>
      <div className="border-t border-border pt-2.5">
        <PostActions post={post} repliesHref={`#${COMMENTS_ID}`} />
      </div>
      {post.payoutDaysLeft !== null ? (
        <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
          <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("payoutNote", { days: post.payoutDaysLeft })}
        </p>
      ) : null}
    </Card>
  );
}

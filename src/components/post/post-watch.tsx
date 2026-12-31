import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CardVideo } from "@/components/content/card-video";
import { ContentHeader } from "@/components/content/content-header";
import { RenderedBody } from "@/components/content/rendered-body";
import { ReadingTracker } from "@/components/reading/reading-tracker";
import { TopicTags } from "@/components/topic/topic-tags";
import { Card } from "@/components/ui/card";
import { ClampedContent } from "@/components/ui/clamped-content";
import { InfoIcon } from "@/components/ui/icons";
import { FollowButton } from "@/components/user/follow-button";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import type { PostDetail as PostDetailDto, PostVideo } from "@/domain/post/post";

import { COMMENTS_ID } from "./post-detail";
import { PostActions } from "./post-actions";
import { PostMeta } from "./post-meta";
import { PostOwnerActions } from "./post-owner-actions";

/**
 * A video post on its own page, as a watch page (docs/UI_DESIGN.md "Watch page", `postLayoutOf`):
 * the video first and large (the same click-to-load facade and player as a card's, CardVideo), the
 * title (the page's one h1), the author with Follow, the shared action row, then the description
 * box: community or topic, age, tags and the body (rendered without its lead player, which is the one
 * above), cut to a few lines with "Show more". `more`: the page's "More videos" for screens without
 * the right column (it sits between the description and the comments). Reports the open and the
 * reading time as the article does (ReadingTracker).
 */
export function PostWatch({ post, more }: { post: PostDetailDto & { video: PostVideo }; more?: ReactNode }) {
  const t = useTranslations("Post");
  return (
    <>
      <article aria-labelledby="post-title" data-slot="post-watch" className="flex flex-col gap-3">
        <ReadingTracker author={post.author.name} permlink={post.permlink} />
        <CardVideo video={post.video} still={post.thumbnailUrl} sizes="(max-width: 760px) 100vw, 760px" eager />
        <div className="flex flex-col gap-3 px-3 sm:px-0">
          <h1 id="post-title" className="font-display text-xl leading-tight font-semibold [overflow-wrap:anywhere] sm:text-[22px]">
            {post.title}
          </h1>
          <ContentHeader actions={<PostOwnerActions author={post.author.name} permlink={post.permlink} />}>
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar user={post.author} size="md" decorative />
              <span className="min-w-0 truncate text-sm">
                <UserLink user={post.author} variant="strong" reputation={post.authorReputation} />
              </span>
              <FollowButton account={post.author.name} />
            </div>
          </ContentHeader>
          <PostActions post={post} repliesHref={`#${COMMENTS_ID}`} />
        </div>
        <Card flushOnPhone className="flex flex-col gap-2.5">
          <PostMeta post={post} reference={post.asOf} editedAt={post.editedAt} hideAuthor />
          <TopicTags tags={post.tags} />
          <ClampedContent>
            <RenderedBody html={post.bodyHtml} variant="post" />
          </ClampedContent>
          {post.payoutDaysLeft !== null ? (
            <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
              <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {t("payoutNote", { days: post.payoutDaysLeft })}
            </p>
          ) : null}
        </Card>
      </article>
      {more ? <div className="xl:hidden">{more}</div> : null}
    </>
  );
}

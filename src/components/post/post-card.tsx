"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { CommunityLink } from "@/components/community/community-link";
import { ActionBar } from "@/components/content/action-bar";
import { ContentImage } from "@/components/content/content-image";
import { useShare } from "@/components/content/use-share";
import { TopicLink } from "@/components/topic/topic-link";
import { Card } from "@/components/ui/card";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";

export type PostCardProps = {
  post: PostSummary;
  /** ISO "now" the page was computed at (PostFeedPage.asOf): the server's reference for time labels. */
  reference: string;
  /** Load the image at once (the first cards, above the fold). */
  eagerImage?: boolean;
};

/** Phones show the image OR a three-line excerpt (approved); from `sm` up, two lines and the image. */
const EXCERPT_CLASS: Record<PostSummary["mobileMedia"], string> = {
  image: "max-sm:hidden",
  excerpt: "line-clamp-3",
  none: "",
};

/**
 * A post in a feed (docs/UI_DESIGN.md, Reddit-style card): community or topic, author and age;
 * title; excerpt; image; the shared action row. Like, vote, tip and save need login, which is
 * not built yet: they show the shared "log in" toast.
 */
export function PostCard({ post, reference, eagerImage = false }: PostCardProps) {
  const t = useTranslations("Post");
  const requireLogin = useRequireLogin();
  const share = useShare();
  const titleId = `post-${post.id}`;
  const place = post.community ? (
    <CommunityLink community={post.community} />
  ) : post.topic ? (
    <TopicLink topic={post.topic} />
  ) : null;

  return (
    <Card as="article" flushOnPhone aria-labelledby={titleId} data-slot="post-card">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
        {place}
        {place ? <span aria-hidden>{t("separator")}</span> : null}
        <UserLink user={post.author} />
        <span aria-hidden>{t("separator")}</span>
        <RelativeTime date={post.createdAt} reference={reference} />
      </div>
      <h2 id={titleId} className="text-[17px] leading-snug font-semibold [overflow-wrap:anywhere] sm:text-[19px]">
        <Link href={post.url} className="focus-ring rounded-sm hover:underline">
          {post.title}
        </Link>
      </h2>
      {post.excerpt ? (
        <p
          className={`text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere] sm:line-clamp-2 ${EXCERPT_CLASS[post.mobileMedia]}`}
        >
          {post.excerpt}
        </p>
      ) : null}
      {post.thumbnailUrl ? <ContentImage src={post.thumbnailUrl} alt={t("imageAlt", { title: post.title })} eager={eagerImage} /> : null}
      <ActionBar
        variant="card"
        like={{ liked: false, count: post.likeCount, onToggle: requireLogin("like") }}
        replies={{ count: post.replyCount, href: post.url }}
        vote={{
          amount: post.payout.amount,
          paidOut: post.payout.paidOut,
          onUpvote: requireLogin("vote"),
          onDownvote: requireLogin("vote"),
        }}
        onTip={requireLogin("tip")}
        save={{ saved: false, onToggle: requireLogin("save") }}
        onShare={() => share({ path: post.url, title: post.title })}
      />
    </Card>
  );
}

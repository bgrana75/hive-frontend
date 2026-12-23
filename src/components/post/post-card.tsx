"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { CardVideo } from "@/components/content/card-video";
import { ContentImage } from "@/components/content/content-image";
import { ImpressionMarker } from "@/components/reading/impression-marker";
import { Card } from "@/components/ui/card";
import type { PostSummary } from "@/domain/post/post";

import { PostActions } from "./post-actions";
import { PostMeta } from "./post-meta";

export type PostCardProps = {
  post: PostSummary;
  /** ISO "now" the page was computed at (PostFeedPage.asOf): the server's reference for time labels. */
  reference: string;
  /** Load the image at once (the first cards, above the fold). */
  eagerImage?: boolean;
  /** Leave the community out of the meta line (the community's own feed). */
  hideCommunity?: boolean;
  /** Leave the author out of the meta line (their own profile). */
  hideAuthor?: boolean;
  /** Pinned by the community's moderators (shown above a community's Hot feed). */
  pinned?: boolean;
};

/** Phones show the image OR a three-line excerpt (approved); from `sm` up, two lines and the image. */
const EXCERPT_CLASS: Record<PostSummary["mobileMedia"], string> = {
  image: "max-sm:hidden",
  excerpt: "line-clamp-3",
  none: "",
};

/**
 * A post in a feed (docs/UI_DESIGN.md, Reddit-style card): author, then community or topic, and age;
 * title; excerpt; image, or the video the post leads with, playable in place (CardVideo); the
 * shared action row (PostActions). For a logged-in reader it reports one
 * impression when it has been on screen (ImpressionMarker; reading signals, docs/RECOMMENDER.md §12).
 */
export function PostCard({ post, reference, eagerImage = false, hideCommunity = false, hideAuthor = false, pinned = false }: PostCardProps) {
  const t = useTranslations("Post");
  const titleId = `post-${post.id}`;

  return (
    <Card as="article" flushOnPhone aria-labelledby={titleId} data-slot="post-card">
      <ImpressionMarker author={post.author.name} permlink={post.permlink} />
      <PostMeta post={post} reference={reference} hideCommunity={hideCommunity} hideAuthor={hideAuthor} pinned={pinned} />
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
      {post.video ? (
        <CardVideo video={post.video} still={post.thumbnailUrl} eager={eagerImage} />
      ) : post.thumbnailUrl ? (
        <ContentImage src={post.thumbnailUrl} alt={t("imageAlt", { title: post.title })} eager={eagerImage} />
      ) : null}
      <PostActions post={post} />
    </Card>
  );
}

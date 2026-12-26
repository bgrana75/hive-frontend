"use client";

import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CommunityLink } from "@/components/community/community-link";
import { notePostOpening } from "@/components/post/post-layout-hint";
import { useLike } from "@/components/like/like-provider";
import { ImpressionMarker } from "@/components/reading/impression-marker";
import { TopicLink } from "@/components/topic/topic-link";
import { LikeIcon, ReplyIcon, VideosIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";
import { formatCount } from "@/lib/format-count";

/**
 * - grid: the Videos view's card (VideoGrid): the thumbnail over the avatar, title, author, place,
 *   age and counts, as on a video site.
 * - row: a compact card with the thumbnail beside the text (a watch page's "More videos").
 */
export type VideoCardLayout = "grid" | "row";

export type VideoCardProps = {
  post: PostSummary;
  /** ISO "now" the page was computed at: the server's reference for the age. */
  reference: string;
  layout?: VideoCardLayout;
  /** Load the thumbnail at once (the first row of the grid). */
  eager?: boolean;
};

/** The thumbnail's `sizes` per layout: the grid's column (one, two or three across), a row card's fixed width. */
const THUMB_SIZES: Record<VideoCardLayout, string> = {
  grid: "(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 360px",
  row: "168px",
};

/**
 * A video post as a video site shows it (docs/UI_DESIGN.md "Videos"): the post's PostSummary with its
 * lead video (`post.video`) and still (`post.thumbnailUrl`). The whole card is one link to the post's
 * watch page (the title is the link; the thumbnail repeats it for the mouse). Nothing plays here: the
 * video's site loads only on the watch page, after a press. No excerpt, no action row, no payout
 * (Videos are never ranked or shown by payout); likes come from the shared like state, so a like
 * given elsewhere shows at once. Reports one impression when on screen.
 */
export function VideoCard({ post, reference, layout = "grid", eager = false }: VideoCardProps) {
  const titleId = `video-${post.id}`;
  const grid = layout === "grid";
  const place = post.community ? <CommunityLink community={post.community} variant="quiet" /> : post.topic ? <TopicLink topic={post.topic} /> : null;

  return (
    <article aria-labelledby={titleId} data-slot="video-card" data-layout={layout} className={grid ? "flex min-w-0 flex-col gap-3" : "flex min-w-0 gap-2.5"}>
      <ImpressionMarker author={post.author.name} permlink={post.permlink} />
      <VideoThumb post={post} sizes={THUMB_SIZES[layout]} eager={eager} className={grid ? "w-full max-sm:rounded-none" : "w-42 shrink-0"} />
      <div className={grid ? "flex min-w-0 gap-3 px-3 sm:px-0" : "flex min-w-0 flex-col gap-0.5"}>
        {grid ? (
          <Link href={post.author.profileUrl} tabIndex={-1} aria-hidden className="shrink-0">
            <UserAvatar user={post.author} size="md" decorative />
          </Link>
        ) : null}
        <div className="flex min-w-0 flex-col gap-0.5">
          <VideoTitle id={titleId} href={post.url} as={grid ? "h2" : "h3"} size={grid ? "md" : "sm"}>
            {post.title}
          </VideoTitle>
          <div className="flex min-w-0 items-center gap-x-1.5 text-[13px] whitespace-nowrap text-muted-foreground">
            <UserLink user={post.author} />
            {place && grid ? (
              <>
                <Dot />
                <span className="min-w-0 truncate">{place}</span>
              </>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] whitespace-nowrap text-muted-foreground">
            <RelativeTime date={post.createdAt} reference={reference} />
            <Dot />
            <VideoCounts post={post} />
          </div>
        </div>
      </div>
    </article>
  );
}

const TITLE_SIZE = { md: "text-[15px] sm:text-base", sm: "text-sm" } as const;

function VideoTitle({ id, href, as: Tag, size, children }: { id: string; href: string; as: "h2" | "h3"; size: keyof typeof TITLE_SIZE; children: ReactNode }) {
  return (
    <Tag id={id} className={`line-clamp-2 font-display leading-snug font-semibold [overflow-wrap:anywhere] ${TITLE_SIZE[size]}`}>
      <Link href={href} onClick={() => notePostOpening(href, true)} className="focus-ring rounded-sm hover:underline">
        {children}
      </Link>
    </Tag>
  );
}

function Dot() {
  const t = useTranslations("Post");
  return (
    <span aria-hidden className="shrink-0">
      {t("separator")}
    </span>
  );
}

/** Likes (the shared like state: the viewer's own like shows filled) and comments, compact. */
function VideoCounts({ post }: { post: PostSummary }) {
  const t = useTranslations("Videos.card");
  const locale = useLocale();
  const like = useLike({ author: post.author.name, permlink: post.permlink }, post.likeCount);
  return (
    <span className="flex shrink-0 items-center gap-x-2.5 tabular-nums">
      <span className={`flex items-center gap-1 ${like.liked ? "text-like" : ""}`} aria-label={t("likes", { count: like.count })}>
        <LikeIcon aria-hidden className={`size-3.5 ${like.liked ? "fill-current" : ""}`} />
        <span aria-hidden>{formatCount(like.count, locale)}</span>
      </span>
      <span className="flex items-center gap-1" aria-label={t("comments", { count: post.replyCount })}>
        <ReplyIcon aria-hidden className="size-3.5" />
        <span aria-hidden>{formatCount(post.replyCount, locale)}</span>
      </span>
    </span>
  );
}

/**
 * A video's still in a 16:9 box with rounded corners, linking to its post, with the source's name
 * (3Speak, YouTube …) in a corner. The still is shown whole: a landscape one fills the box, an
 * upright one (a short, a phone video) sits in the middle over a blurred, enlarged copy of itself
 * (the same file, so no second download), never cropped to a strip. No still: the muted panel and
 * the videos mark. `className`: placement and width only.
 */
export function VideoThumb({ post, sizes, eager = false, className = "" }: { post: PostSummary; sizes: string; eager?: boolean; className?: string }) {
  const t = useTranslations("Videos.card");
  return (
    <Link
      href={post.url}
      onClick={() => notePostOpening(post.url, post.video !== null)}
      tabIndex={-1}
      aria-hidden
      data-slot="video-thumb"
      className={`press-sink relative block aspect-video overflow-hidden rounded-xl bg-muted ${className}`}
    >
      {post.thumbnailUrl ? (
        <>
          <Image src={post.thumbnailUrl} alt="" fill sizes={sizes} loading={eager ? "eager" : "lazy"} className="scale-110 object-cover opacity-60 blur-xl" />
          <Image src={post.thumbnailUrl} alt="" fill sizes={sizes} loading={eager ? "eager" : "lazy"} className="object-contain" />
        </>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-muted-foreground">
          <VideosIcon className="size-8" />
        </span>
      )}
      {post.video ? (
        <span className="absolute start-2 bottom-2 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground" title={t("source", { name: post.video.name })}>
          {post.video.name}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * The Videos view's grid: one column on phones, two from a 36rem column, three from 60rem (by the
 * column's own width, so the left navigation counts). The feed (PostFeed) and its skeleton use it.
 */
export function VideoGrid({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="@container" role={label ? "status" : undefined} aria-label={label}>
      <div data-slot="video-grid" className="grid grid-cols-1 gap-x-4 gap-y-6 @min-[36rem]:grid-cols-2 @min-[60rem]:grid-cols-3">
        {children}
      </div>
    </div>
  );
}

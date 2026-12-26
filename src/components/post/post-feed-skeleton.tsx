import { useTranslations } from "next-intl";

import { SnapTimelineSkeleton } from "@/components/snap/snap-timeline-skeleton";
import { VideoGridSkeleton } from "@/components/video/video-grid-skeleton";
import { feedLayoutOf, type PostScope } from "@/domain/post/post";

import { PostCardSkeleton } from "./post-card-skeleton";

const SKELETON_CARDS = 3;

/** The posts feed while its first page loads (cards or compact rows, in the reader's view). Announced once as "Loading posts". */
export function PostFeedSkeleton() {
  const t = useTranslations("Feed");
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-2 sm:gap-3.5">
      {Array.from({ length: SKELETON_CARDS }, (_, index) => (
        <PostCardSkeleton key={index} />
      ))}
    </div>
  );
}

/** Each section's loading layout: posts (cards or compact rows), snaps (avatar-column rows), videos (the grid). */
export type FeedSkeletonLayout = "posts" | "snaps" | "videos";

/** A posts scope's loading layout (`feedLayoutOf`): the Videos view is the grid, every other scope the posts. */
export const feedSkeletonOf = (scope: PostScope): FeedSkeletonLayout => (feedLayoutOf(scope) === "grid" ? "videos" : "posts");

/**
 * THE feed skeleton: one per section's layout, each mirroring its real list after the redesign.
 * Pass a `layout`, or a posts `scope` (`feedSkeletonOf`).
 */
export function FeedSkeleton(props: { layout: FeedSkeletonLayout } | { scope: PostScope }) {
  const layout = "layout" in props ? props.layout : feedSkeletonOf(props.scope);
  if (layout === "videos") return <VideoGridSkeleton />;
  if (layout === "snaps") return <SnapTimelineSkeleton />;
  return <PostFeedSkeleton />;
}

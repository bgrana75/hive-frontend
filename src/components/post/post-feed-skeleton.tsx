import { useTranslations } from "next-intl";

import { VideoGridSkeleton } from "@/components/video/video-grid-skeleton";
import { feedLayoutOf, type PostScope } from "@/domain/post/post";

import { PostCardSkeleton } from "./post-card-skeleton";

const SKELETON_CARDS = 3;

/** The feed while its first page loads. Announced once as "Loading posts". */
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

/** A scoped feed's skeleton in its layout (`feedLayoutOf`): the grid of video cards, or the list of post cards. */
export function FeedSkeleton({ scope }: { scope: PostScope }) {
  return feedLayoutOf(scope) === "grid" ? <VideoGridSkeleton /> : <PostFeedSkeleton />;
}

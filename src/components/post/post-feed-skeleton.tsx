import { useTranslations } from "next-intl";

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

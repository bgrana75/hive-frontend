import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

import { VideoGrid } from "./video-card";

const SKELETON_CARDS = 6;

/** One VideoCard (grid layout) while it loads: the 16:9 thumbnail, the avatar, a two-line title and two lines of details. */
export function VideoCardSkeleton() {
  return (
    <div className="flex flex-col gap-3" data-slot="video-card-skeleton">
      <Skeleton className="aspect-video w-full rounded-xl max-sm:rounded-none" />
      <div className="flex gap-3 px-3 sm:px-0">
        <Skeleton className="size-10 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-2 pt-0.5">
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3.5 w-1/3" />
        </div>
      </div>
    </div>
  );
}

/** The Videos view's grid while its first page loads. Announced once as "Loading posts". */
export function VideoGridSkeleton() {
  const t = useTranslations("Feed");
  return (
    <VideoGrid label={t("loading")}>
      {Array.from({ length: SKELETON_CARDS }, (_, index) => (
        <VideoCardSkeleton key={index} />
      ))}
    </VideoGrid>
  );
}

import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

import { SnapList } from "./snap-list";

const SKELETON_SNAPS = 4;

/** A snap row while the timeline loads: avatar, meta line, two lines of text and action row. */
function SnapCardSkeleton() {
  return (
    <div aria-hidden className="flex gap-3 px-3 py-3 sm:px-4 sm:py-3.5">
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="flex flex-1 flex-col gap-2.5">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-16 rounded-full" />
          <Skeleton className="h-10 w-12 rounded-full" />
          <Skeleton className="ml-auto h-10 w-32 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/** The timeline while its first page loads. Announced once as "Loading snaps". */
export function SnapTimelineSkeleton() {
  const t = useTranslations("Snaps");
  return (
    <div role="status" aria-label={t("loading")}>
      <SnapList>
        {Array.from({ length: SKELETON_SNAPS }, (_, index) => (
          <SnapCardSkeleton key={index} />
        ))}
      </SnapList>
    </div>
  );
}

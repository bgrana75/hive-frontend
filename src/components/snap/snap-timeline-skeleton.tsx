import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

import { SnapList } from "./snap-list";

const SKELETON_SNAPS = 4;

/**
 * A snap row while the timeline loads, in SnapCard's own grid: the avatar column, the meta line, two
 * lines of text, and the action row under the text (across the whole row on phones), divided from
 * the next row by the list's hairline.
 */
function SnapCardSkeleton() {
  return (
    <div aria-hidden data-slot="snap-card-skeleton" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 pt-3 pb-1 sm:px-4 sm:pt-3.5">
      <Skeleton className="row-span-2 size-10 rounded-full" />
      <Skeleton className="mt-0.5 h-3.5 w-44" />
      <div className="flex flex-col gap-2 pt-1.5">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="col-span-2 flex items-center gap-2 py-1 sm:col-span-1 sm:col-start-2">
        <Skeleton className="h-10 w-16 rounded-full" />
        <Skeleton className="h-10 w-12 rounded-full" />
        <Skeleton className="ml-auto h-10 w-32 rounded-full" />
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

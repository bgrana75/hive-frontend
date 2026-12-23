import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_SNAPS = 4;

/** A snap while the timeline loads: the same frame, avatar, meta line, two lines of text and action row. */
function SnapCardSkeleton() {
  return (
    <Card flushOnPhone aria-hidden>
      <div className="flex gap-3">
        <Skeleton className="size-11 shrink-0 rounded-full" />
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
    </Card>
  );
}

/** The timeline while its first page loads. Announced once as "Loading snaps". */
export function SnapTimelineSkeleton() {
  const t = useTranslations("Snaps");
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-3.5 max-sm:gap-0 max-sm:[&>*+*]:-mt-px">
      {Array.from({ length: SKELETON_SNAPS }, (_, index) => (
        <SnapCardSkeleton key={index} />
      ))}
    </div>
  );
}

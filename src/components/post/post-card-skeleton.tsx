import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** A post card while the feed loads: the same frame, meta line, title, excerpt, image and action row heights. */
export function PostCardSkeleton() {
  return (
    <Card flushOnPhone aria-hidden>
      <div className="flex items-center gap-2">
        <Skeleton className="size-[22px] rounded-full" />
        <Skeleton className="h-3.5 w-48" />
      </div>
      <Skeleton className="h-5.5 w-3/4" />
      <Skeleton className="h-3.5 w-full max-sm:hidden" />
      <Skeleton className="h-3.5 w-5/6 max-sm:hidden" />
      <Skeleton className="h-50 w-full sm:h-65" />
      <div className="flex items-center gap-2">
        <Skeleton className="h-10 w-16 rounded-full" />
        <Skeleton className="h-10 w-14 rounded-full" />
        <Skeleton className="ml-auto h-10 w-32 rounded-full" />
      </div>
    </Card>
  );
}

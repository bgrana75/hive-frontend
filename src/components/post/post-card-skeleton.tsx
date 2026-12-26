import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A post card while the feed loads, in the reader's view with no flash: the same frame and the same
 * `compact:` rules as PostCard (the view is `data-post-view` on <html>, set before the first paint).
 * Card: meta line, title, excerpt, picture, action row. Compact: meta line, a smaller title, the
 * thumbnail on the right, action row.
 */
export function PostCardSkeleton() {
  return (
    <Card flushOnPhone compactable aria-hidden data-slot="post-card-skeleton">
      <div className="flex flex-col gap-2.5 compact:gap-1.5">
        <div className="flex gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2.5 compact:gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="size-[22px] rounded-full" />
              <Skeleton className="h-3.5 w-48 compact:w-40" />
            </div>
            <Skeleton className="h-5.5 w-3/4 compact:h-4.5 compact:w-11/12" />
            <Skeleton className="hidden h-4.5 w-1/2 compact:block" />
            <Skeleton className="h-3.5 w-full max-sm:hidden compact:hidden" />
            <Skeleton className="h-3.5 w-5/6 max-sm:hidden compact:hidden" />
            <Skeleton className="h-50 w-full sm:h-65 compact:hidden" />
          </div>
          <Skeleton className="hidden h-15 w-20 shrink-0 self-start rounded-lg compact:block sm:h-18 sm:w-24" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-16 rounded-full" />
          <Skeleton className="h-10 w-14 rounded-full" />
          <Skeleton className="ml-auto h-10 w-32 rounded-full" />
        </div>
      </div>
    </Card>
  );
}

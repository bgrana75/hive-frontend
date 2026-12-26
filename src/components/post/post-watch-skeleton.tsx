import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A watch page while the post loads (PostWatch's layout): the 16:9 video first, the title, the author
 * with Follow, the action row, then the description box.
 */
export function PostWatchSkeleton() {
  const t = useTranslations("Post");
  return (
    <div role="status" aria-label={t("loading")} data-slot="post-watch-skeleton" className="flex flex-col gap-3">
      <div aria-hidden className="flex flex-col gap-3">
        <Skeleton className="aspect-video w-full rounded-lg" />
        <div className="flex flex-col gap-3 px-3 sm:px-0">
          <Skeleton className="h-6 w-4/5 sm:h-7" />
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-9 w-20 rounded-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-10 w-16 rounded-full" />
            <Skeleton className="h-10 w-14 rounded-full" />
            <Skeleton className="ml-auto h-10 w-32 rounded-full" />
          </div>
        </div>
        <Card flushOnPhone className="flex flex-col gap-2.5">
          <Skeleton className="h-3.5 w-56" />
          <Skeleton className="h-6 w-40 rounded-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </Card>
      </div>
    </div>
  );
}

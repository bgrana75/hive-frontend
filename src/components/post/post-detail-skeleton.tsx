import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The post page while the post loads: the same frame, meta line, title, body lines and action row. */
export function PostDetailSkeleton() {
  const t = useTranslations("Post");
  return (
    <Card padding="lg" flushOnPhone role="status" aria-label={t("loading")}>
      <div aria-hidden className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Skeleton className="size-[22px] rounded-full" />
          <Skeleton className="h-3.5 w-56" />
        </div>
        <Skeleton className="h-7 w-4/5" />
        <Skeleton className="h-6 w-40 rounded-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <div className="flex items-center gap-2 pt-2">
          <Skeleton className="h-10 w-16 rounded-full" />
          <Skeleton className="h-10 w-14 rounded-full" />
          <Skeleton className="ml-auto h-10 w-32 rounded-full" />
        </div>
      </div>
    </Card>
  );
}

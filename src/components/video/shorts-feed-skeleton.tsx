import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

/** The Shorts view while its first page loads: one short's frame (stage and details). Announced once. */
export function ShortsFeedSkeleton() {
  const t = useTranslations("Feed");
  return (
    <div role="status" aria-label={t("loading")} className="hc-short">
      <div className="hc-short-frame">
        <Skeleton className="hc-short-stage" />
      </div>
      <div className="hc-short-info">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-4 w-32" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-9 w-full" />
      </div>
    </div>
  );
}

import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";

/** A thread while it loads: a few comment rows of the right shape. */
export function CommentThreadSkeleton() {
  const t = useTranslations("Comments");
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-5">
      {[0, 1, 2].map((row) => (
        <div key={row} aria-hidden className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-3.5 w-40" />
          </div>
          <div className="ml-9 flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-7 w-48" />
          </div>
        </div>
      ))}
    </div>
  );
}

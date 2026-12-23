import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** A community or topic page header while it loads: the same frame, picture and line heights. */
export function PageHeaderSkeleton() {
  return (
    <Card padding="lg" flushOnPhone aria-hidden>
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-6.5 w-1/2" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </div>
    </Card>
  );
}

const SKELETON_ROWS = 8;

/** The directory list (or another list of rows: search results) while it loads. Announced once, as `label` when given. */
export function CommunityRowsSkeleton({ label }: { label?: string } = {}) {
  const t = useTranslations("Community");
  return (
    <Card flushOnPhone role="status" aria-label={label ?? t("directory.loading")}>
      <Skeleton className="h-4 w-40" />
      <ul className="flex flex-col">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <li key={index} className="flex items-center gap-3 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-9 w-16 rounded-full" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

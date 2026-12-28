import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The drafts list while it loads: rows shaped like the list's. */
export function DraftListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Card as="section" padding="none" flushOnPhone aria-busy>
      <ul className="divide-y divide-border">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index} className="flex flex-col gap-2 px-4 py-3.5">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

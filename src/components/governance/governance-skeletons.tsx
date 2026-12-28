import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const ROWS = 8;

/** A governance list (witnesses, proposals) while it loads: the rows' shape. Announced once as `label`. */
export function GovernanceRowsSkeleton({ label }: { label: string }) {
  return (
    <Card flushOnPhone role="status" aria-label={label}>
      <Skeleton className="h-4 w-40" />
      <ul className="flex flex-col">
        {Array.from({ length: ROWS }, (_, index) => (
          <li key={index} className="flex items-center gap-3 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="h-8 w-16 rounded-full" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

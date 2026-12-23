import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The history card's shape while it loads. */
export function WalletHistorySkeleton() {
  return (
    <Card flushOnPhone aria-hidden>
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-9 w-full max-w-md rounded-full" />
      {[0, 1, 2, 3, 4].map((index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/5" />
          </div>
          <Skeleton className="h-3.5 w-24" />
        </div>
      ))}
    </Card>
  );
}

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The profile editor while the profile is read from the chain. */
export function ProfileEditSkeleton() {
  return (
    <Card as="section" padding="lg" flushOnPhone aria-busy>
      <Skeleton className="h-7 w-40" />
      <div className="flex flex-col gap-4 pt-1">
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
      </div>
    </Card>
  );
}

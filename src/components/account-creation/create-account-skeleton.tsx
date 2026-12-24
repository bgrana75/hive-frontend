import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The new account page while the person's status loads: the panel's outline. */
export function CreateAccountSkeleton() {
  return (
    <Card data-slot="create-account-skeleton">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-40" />
    </Card>
  );
}

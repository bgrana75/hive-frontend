import { cn } from "cn";
import type { ComponentProps } from "react";

/** A placeholder block while content loads. Give it the size of what it stands in for. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden className={cn("animate-pulse rounded-lg bg-accent", className)} {...props} />;
}

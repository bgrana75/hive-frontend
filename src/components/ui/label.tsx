import { cn } from "cn";
import type { ComponentProps } from "react";

export type LabelProps = Omit<ComponentProps<"label">, "className"> & { className?: string };

/** A form label. Field wrappers in src/components/form render it; forms rarely need it directly. */
export function Label({ className, ...props }: LabelProps) {
  return (
    <label
      data-slot="label"
      className={cn("flex items-center gap-2 text-sm leading-snug font-semibold select-none", className)}
      {...props}
    />
  );
}

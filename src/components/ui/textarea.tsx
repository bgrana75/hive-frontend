import { cn } from "cn";
import type { ComponentProps } from "react";

import { FIELD_SURFACE } from "@/components/ui/control";

export type TextareaProps = Omit<ComponentProps<"textarea">, "className"> & {
  /** Placement only (margins, flex, width). */
  className?: string;
};

/** Multi-line text entry; grows with its content from two lines. */
export function Textarea({ className, rows = 2, ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      rows={rows}
      className={cn(FIELD_SURFACE, "field-sizing-content min-h-20 resize-y rounded-lg px-3.5 py-3 leading-normal", className)}
      {...props}
    />
  );
}

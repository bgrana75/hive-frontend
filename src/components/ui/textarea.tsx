import { cn } from "cn";
import type { ComponentProps } from "react";

import { FIELD_SURFACE } from "@/components/ui/control";

export type TextareaProps = Omit<ComponentProps<"textarea">, "className" | "size"> & {
  /**
   * `md`: from two lines (comments, forms). `lg`: a tall writing area (a post's body). `pane`: the
   * tall area beside its preview, which stops growing at 70% of the screen and scrolls inside.
   */
  size?: "md" | "lg" | "pane";
  /** Placement only (margins, flex, width). */
  className?: string;
};

const MIN_HEIGHT = { md: "min-h-20", lg: "min-h-80", pane: "min-h-80 max-h-[70vh]" } as const;

/** Multi-line text entry; grows with its content from its minimum height. */
export function Textarea({ className, rows = 2, size = "md", ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      rows={rows}
      className={cn(FIELD_SURFACE, "field-sizing-content resize-y rounded-lg px-3.5 py-3 leading-normal", MIN_HEIGHT[size], className)}
      {...props}
    />
  );
}

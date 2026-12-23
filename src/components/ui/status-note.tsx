import type { ReactNode } from "react";

import { WarningIcon } from "@/components/ui/icons";

/**
 * A one-line status note above a list or view: something about the data the reader should know
 * (part of it could not load, it may be incomplete). Not an error state: the view still shows
 * what it has. Announced politely (`role="status"`).
 */
export function StatusNote({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      data-slot="status-note"
      className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground max-sm:px-3 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      <WarningIcon aria-hidden />
      {children}
    </p>
  );
}

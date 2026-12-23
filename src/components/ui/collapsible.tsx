"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import type { ReactNode } from "react";

import { CONTROL_SIZE } from "@/components/ui/control";
import { ChevronDownIcon } from "@/components/ui/icons";

export type CollapsibleProps = {
  /** The always-visible row that opens and closes the panel. */
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
};

/**
 * A disclosure: a full-width row with a chevron that shows or hides what is under it. For content
 * that a wide screen shows in its sidebar and a phone tucks away (a community's "About" boxes).
 * Closed by default; the panel's content stays out of the way until opened.
 */
export function Collapsible({ title, children, defaultOpen = false }: CollapsibleProps) {
  return (
    <CollapsiblePrimitive.Root defaultOpen={defaultOpen} data-slot="collapsible" className="flex flex-col">
      <CollapsiblePrimitive.Trigger
        className={`focus-ring group flex w-full items-center justify-between gap-3 rounded-lg text-left font-semibold ${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text}`}
      >
        {title}
        <ChevronDownIcon aria-hidden className="size-[18px] shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Panel className="flex flex-col gap-3 pt-2">{children}</CollapsiblePrimitive.Panel>
    </CollapsiblePrimitive.Root>
  );
}

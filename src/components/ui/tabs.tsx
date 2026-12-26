"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";
import { useEffect, useRef } from "react";

import { CONTROL_SIZE } from "@/components/ui/control";
import { keepInRow } from "@/components/ui/scroll-row";

/**
 * The pill bar from the mock-ups (Best / Hot / New / Top, For you / Following / Latest).
 * The selected pill has a surface and border; the others are quiet. Panels are optional: a sort
 * bar that changes the list below uses Tabs + TabsList + TabsTrigger only, with `value` and
 * `onValueChange`.
 */
export function Tabs(props: Omit<TabsPrimitive.Root.Props, "className">) {
  return <TabsPrimitive.Root data-slot="tabs" className="flex flex-col gap-3.5" {...props} />;
}

const LIST_OVERFLOW = {
  /** Pills that do not fit go to the next line (the default). */
  wrap: "flex-wrap",
  /**
   * One line that scrolls sideways when the pills do not fit (the six search tabs on a phone). The
   * padding, given back by the negative margin, keeps the focus ring inside the scroll box.
   */
  scroll: "-m-1 overflow-x-auto overscroll-x-contain p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
} as const;

/** `overflow="scroll"`: after a render, a selected pill that is cut off is scrolled into the middle of the row. */
export function TabsList({ overflow = "wrap", ...props }: Omit<TabsPrimitive.List.Props, "className" | "ref"> & { overflow?: keyof typeof LIST_OVERFLOW }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = ref.current;
    const active = overflow === "scroll" ? list?.querySelector<HTMLElement>("[data-active]") : null;
    if (list && active) keepInRow(list, active);
  });
  return <TabsPrimitive.List ref={ref} data-slot="tabs-list" className={cn("flex items-center gap-1.5", LIST_OVERFLOW[overflow])} {...props} />;
}

/** `tone="section"`: the selected pill wears the page's section accent (a section's own order tabs: Snaps' Latest), as `LinkTabs`. */
export function TabsTrigger({
  size = "md",
  tone = "neutral",
  ...props
}: Omit<TabsPrimitive.Tab.Props, "className"> & { size?: "md" | "sm"; tone?: "neutral" | "section" }) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-transparent px-3.5 font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-disabled:cursor-not-allowed data-disabled:opacity-50 [&_svg]:size-4",
        tone === "section" ? "data-active:bg-section-muted data-active:text-section" : "data-active:border-border data-active:bg-card data-active:text-foreground",
        CONTROL_SIZE[size].height,
        CONTROL_SIZE[size].text,
      )}
      {...props}
    />
  );
}

export function TabsContent(props: Omit<TabsPrimitive.Panel.Props, "className">) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className="focus-ring rounded-lg" {...props} />;
}

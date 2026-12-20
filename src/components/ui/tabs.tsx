"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";

import { CONTROL_SIZE } from "@/components/ui/control";

/**
 * The pill bar from the mock-ups (Best / Hot / New / Top, For you / Following / Latest).
 * The selected pill has a surface and border; the others are quiet. Panels are optional: a sort
 * bar that changes the list below uses Tabs + TabsList + TabsTrigger only, with `value` and
 * `onValueChange`.
 */
export function Tabs(props: Omit<TabsPrimitive.Root.Props, "className">) {
  return <TabsPrimitive.Root data-slot="tabs" className="flex flex-col gap-3.5" {...props} />;
}

export function TabsList(props: Omit<TabsPrimitive.List.Props, "className">) {
  return <TabsPrimitive.List data-slot="tabs-list" className="flex flex-wrap items-center gap-1.5" {...props} />;
}

export function TabsTrigger({ size = "md", ...props }: Omit<TabsPrimitive.Tab.Props, "className"> & { size?: "md" | "sm" }) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-transparent px-3.5 font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-disabled:cursor-not-allowed data-disabled:opacity-50 [&_svg]:size-4",
        "data-active:border-border data-active:bg-card data-active:text-foreground",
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

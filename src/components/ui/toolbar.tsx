"use client";

import { Toolbar as ToolbarPrimitive } from "@base-ui/react/toolbar";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A row of icon tools (the composer's formatting bar). One Tab stop: the arrow keys, Home and End
 * move between the tools (Base UI Toolbar, roving focus). When the tools do not fit (a phone) the
 * row scrolls sideways; the focused tool is scrolled into view.
 */
export function Toolbar({ label, children, ...props }: Omit<ToolbarPrimitive.Root.Props, "className" | "aria-label"> & { label: string }) {
  return (
    <ToolbarPrimitive.Root
      data-slot="toolbar"
      aria-label={label}
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      {...props}
    >
      {children}
    </ToolbarPrimitive.Root>
  );
}

/** A thin line between groups of tools. */
export function ToolbarSeparator() {
  return <ToolbarPrimitive.Separator data-slot="toolbar-separator" className="mx-1 h-5 w-px shrink-0 bg-border" />;
}

export type ToolbarButtonProps = Omit<ToolbarPrimitive.Button.Props, "className" | "render" | "children" | "aria-label"> & {
  /** The tool's name: its accessible name and its tooltip. */
  label: string;
  icon: ReactNode;
  /** Its keyboard shortcut, as written for people ("Ctrl+B") and for `aria-keyshortcuts` ("Control+B"). */
  shortcut?: { text: string; aria: string };
  /** The button opens the DropdownMenu it sits in (put it inside `<DropdownMenu>`). */
  menuTrigger?: boolean;
};

/** One tool: a quiet icon button with a tooltip naming it and its shortcut. */
export function ToolbarButton({ label, icon, shortcut, menuTrigger = false, ...props }: ToolbarButtonProps) {
  const t = useTranslations("UI");
  const button = <Button variant="ghost" size="icon-sm" label={label} aria-keyshortcuts={shortcut?.aria} />;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ToolbarPrimitive.Button data-slot="toolbar-button" render={menuTrigger ? <DropdownMenuTrigger render={button} /> : button} {...props}>
            {icon}
          </ToolbarPrimitive.Button>
        }
      />
      <TooltipContent>{shortcut ? t("withShortcut", { label, keys: shortcut.text }) : label}</TooltipContent>
    </Tooltip>
  );
}

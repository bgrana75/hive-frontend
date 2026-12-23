"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { cn } from "cn";
import type { ReactNode } from "react";

import { CONTROL_SIZE, FIELD_SURFACE } from "@/components/ui/control";
import { CheckIcon, ChevronDownIcon } from "@/components/ui/icons";
import { MENU_ITEM, POPUP_SURFACE } from "@/components/ui/popup";

/**
 * A text field that searches a list and picks one item from it (Base UI Combobox). The parent owns
 * the items (often loaded as the user types: pass `filter={null}` and the results as `items`).
 * Compose:
 * <Combobox items={…} value={…} onValueChange={…}>
 *   <ComboboxInput label=… leading={…} />
 *   <ComboboxContent status={…} empty={…}>{(item) => <ComboboxItem value={item}>…</ComboboxItem>}</ComboboxContent>
 * </Combobox>
 * Pill-shaped like the other single-line fields; the list uses the shared popup surface.
 */
export const Combobox = ComboboxPrimitive.Root;

export type ComboboxInputProps = Omit<ComboboxPrimitive.Input.Props, "className" | "size"> & {
  /** Something shown at the start of the field (the selected item's picture). */
  leading?: ReactNode;
  /** Accessible name of the "open the list" button. */
  triggerLabel: string;
  /** Placement only (margins, flex, width). */
  className?: string;
};

export function ComboboxInput({ leading, triggerLabel, className, ...props }: ComboboxInputProps) {
  return (
    <ComboboxPrimitive.InputGroup data-slot="combobox" className={cn("relative flex w-full min-w-0 items-center", className)}>
      {leading ? <span className="pointer-events-none absolute left-3 flex items-center">{leading}</span> : null}
      <ComboboxPrimitive.Input
        className={cn(FIELD_SURFACE, CONTROL_SIZE.md.height, "rounded-full pr-10", leading ? "pl-10" : "pl-4")}
        {...props}
      />
      <ComboboxPrimitive.Trigger
        aria-label={triggerLabel}
        className="focus-ring absolute right-1.5 flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
      >
        <ChevronDownIcon aria-hidden className="size-4" />
      </ComboboxPrimitive.Trigger>
    </ComboboxPrimitive.InputGroup>
  );
}

export type ComboboxContentProps<Item> = {
  /** The rows: called for each item of the root's `items`. */
  children: (item: Item) => ReactNode;
  /** A line above the list (searching, an error, a hint); announced politely. */
  status?: ReactNode;
  /** Shown when the list has no items. */
  empty?: ReactNode;
  busy?: boolean;
};

export function ComboboxContent<Item>({ children, status, empty, busy = false }: ComboboxContentProps<Item>) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner sideOffset={4} className="isolate z-50 outline-none">
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          aria-busy={busy || undefined}
          className={cn(POPUP_SURFACE, "w-(--anchor-width) max-w-(--available-width)")}
        >
          <div className="max-h-[min(var(--available-height),22rem)] overflow-y-auto overscroll-contain">
            <ComboboxPrimitive.Status className="empty:hidden">
              {status ? <p className="flex items-center gap-2 px-2.5 py-2 text-[13px] text-muted-foreground">{status}</p> : null}
            </ComboboxPrimitive.Status>
            <ComboboxPrimitive.Empty className="empty:hidden">
              {empty ? <p className="px-2.5 py-2 text-[13px] text-muted-foreground">{empty}</p> : null}
            </ComboboxPrimitive.Empty>
            <ComboboxPrimitive.List>{children}</ComboboxPrimitive.List>
          </div>
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

/** One row of the list: a picture, a name and a detail line, as the caller composes them; a check marks the chosen one. */
export function ComboboxItem({ children, ...props }: Omit<ComboboxPrimitive.Item.Props, "className">) {
  return (
    <ComboboxPrimitive.Item data-slot="combobox-item" className={cn(MENU_ITEM, "py-1.5 pr-8")} {...props}>
      {children}
      <ComboboxPrimitive.ItemIndicator className="absolute right-2.5 flex items-center">
        <CheckIcon aria-hidden className="size-4" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  );
}

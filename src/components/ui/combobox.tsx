"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { cn } from "cn";
import { useRef, type FocusEvent, type MouseEvent, type ReactNode } from "react";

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

export type ComboboxInputProps = Omit<ComboboxPrimitive.Input.Props, "className" | "size" | "onFocus" | "onMouseUp"> & {
  /** Something shown at the start of the field (the selected item's picture, the search icon). */
  leading?: ReactNode;
  /**
   * Accessible name of the "open the list" chevron button. Leave it out for a field whose list
   * only follows typing (the header search), which then has no chevron. A field with a chevron
   * shows the chosen item's label, so focusing it selects that label: typing then starts a new
   * query instead of being added to the label ("My bloghivebr").
   */
  triggerLabel?: string;
  /** Placement only (margins, flex, width). */
  className?: string;
};

export function ComboboxInput({ leading, triggerLabel, className, ...props }: ComboboxInputProps) {
  // The mouse-up of the press that focused the field would place the caret and undo the selection.
  const justFocused = useRef(false);
  const selectLabel = (event: FocusEvent<HTMLInputElement>) => {
    if (!triggerLabel) return;
    event.currentTarget.select();
    justFocused.current = true;
  };
  const keepSelection = (event: MouseEvent<HTMLInputElement>) => {
    if (justFocused.current) event.preventDefault();
    justFocused.current = false;
  };
  return (
    <ComboboxPrimitive.InputGroup data-slot="combobox" className={cn("relative flex w-full min-w-0 items-center", className)}>
      {leading ? <span className="pointer-events-none absolute left-3 flex items-center">{leading}</span> : null}
      <ComboboxPrimitive.Input
        className={cn(
          FIELD_SURFACE,
          CONTROL_SIZE.md.height,
          "rounded-full text-ellipsis [&::-webkit-search-cancel-button]:hidden",
          triggerLabel ? "pr-10" : "pr-4",
          leading ? "pl-10" : "pl-4",
        )}
        onFocus={selectLabel}
        onMouseUp={keepSelection}
        {...props}
      />
      {triggerLabel ? (
        <ComboboxPrimitive.Trigger
          aria-label={triggerLabel}
          className="focus-ring absolute right-1.5 flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
        >
          <ChevronDownIcon aria-hidden className="size-4" />
        </ComboboxPrimitive.Trigger>
      ) : null}
    </ComboboxPrimitive.InputGroup>
  );
}

export type ComboboxChipProps = {
  /** The chosen item's picture. */
  leading?: ReactNode;
  /** The chosen item's label: truncated with an ellipsis past the chip's width; the tooltip shows it whole. */
  children: string;
  /** Says what the chip chooses and the current choice ("Community: No community"). */
  "aria-label": string;
  id?: string;
};

/**
 * A compact trigger in place of the field (a choice that sits in a row of actions, the snap
 * composer's community): a small pill only as wide as its label (at most 12rem), picture, label,
 * chevron. Opening it shows the list with the search field inside the popup (pass `header` to
 * ComboboxContent). The control is 36px high like the small buttons beside it; on phones its touch
 * area reaches 44px.
 */
export function ComboboxChip({ leading, children, ...props }: ComboboxChipProps) {
  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-chip"
      title={children}
      className={cn(
        "focus-ring relative inline-flex max-w-48 min-w-0 shrink cursor-pointer items-center gap-1.5 rounded-full border border-input bg-background pr-2 pl-1.5 text-foreground transition-colors hover:bg-accent",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:-inset-y-1",
        CONTROL_SIZE.sm.height,
        CONTROL_SIZE.sm.text,
      )}
      {...props}
    >
      {leading}
      <span className="min-w-0 truncate">{children}</span>
      <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
    </ComboboxPrimitive.Trigger>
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
  /** Above the list, outside its scroll: the search field of a chip-triggered list. */
  header?: ReactNode;
  /** Under the list, outside its scroll: a note about the current choice. */
  footer?: ReactNode;
  /** As wide as the trigger (a field), or a fixed comfortable width (a small chip). */
  width?: "anchor" | "wide";
};

export function ComboboxContent<Item>({ children, status, empty, busy = false, header, footer, width = "anchor" }: ComboboxContentProps<Item>) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner sideOffset={4} className="isolate z-50 outline-none">
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          aria-busy={busy || undefined}
          className={cn(POPUP_SURFACE, width === "wide" ? "w-80" : "w-(--anchor-width)", "max-w-(--available-width)")}
        >
          {header ? <div className="pb-1">{header}</div> : null}
          <div className="max-h-[min(var(--available-height),24rem)] overflow-y-auto overscroll-contain max-sm:max-h-[min(var(--available-height),70dvh)]">
            <ComboboxPrimitive.Status className="empty:hidden">
              {status ? <p className="flex items-center gap-2 px-2.5 py-2 text-[13px] text-muted-foreground">{status}</p> : null}
            </ComboboxPrimitive.Status>
            <ComboboxPrimitive.Empty className="empty:hidden">
              {empty ? <p className="px-2.5 py-2 text-[13px] text-muted-foreground">{empty}</p> : null}
            </ComboboxPrimitive.Empty>
            <ComboboxPrimitive.List>{children}</ComboboxPrimitive.List>
          </div>
          {footer ? <p className="border-t border-border px-2.5 pt-2 pb-1 text-xs text-muted-foreground">{footer}</p> : null}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

/**
 * A group of rows (the header search's Communities / People / Topics; the community picker's
 * sections), with an optional label; a divider separates it from the group above. With groups, the
 * root's `items` is a list of `{ value, items }` and ComboboxContent's children render one group
 * each; the group renders its rows with `children` for each of `items`.
 */
export function ComboboxGroup<Item>({ label, items, children }: { label?: ReactNode; items: readonly Item[]; children: (item: Item) => ReactNode }) {
  return (
    <ComboboxPrimitive.Group items={items as Item[]} data-slot="combobox-group" className="py-1 first:pt-0 last:pb-0 not-first:border-t not-first:border-border">
      {label ? <ComboboxPrimitive.GroupLabel className="px-2.5 pt-1.5 pb-1 text-xs font-semibold text-muted-foreground">{label}</ComboboxPrimitive.GroupLabel> : null}
      <ComboboxPrimitive.Collection>{children}</ComboboxPrimitive.Collection>
    </ComboboxPrimitive.Group>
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

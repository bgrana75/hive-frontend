"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { cn } from "cn";

import { CONTROL_SIZE, FIELD_SURFACE } from "@/components/ui/control";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "@/components/ui/icons";
import { POPUP_SURFACE, MENU_ITEM } from "@/components/ui/popup";

/**
 * A single choice from a short list, shown in a popup. Compose:
 * <Select items={…}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>…</SelectContent></Select>
 */
export const Select = SelectPrimitive.Root;

/** A labelled set of options. Base UI requires the label inside its group, so it is a prop. */
export function SelectGroup({
  label,
  children,
  ...props
}: Omit<SelectPrimitive.Group.Props, "className"> & { label?: string }) {
  return (
    <SelectPrimitive.Group data-slot="select-group" {...props}>
      {label ? (
        <SelectPrimitive.GroupLabel className="px-2.5 py-1.5 text-xs font-semibold text-muted-foreground">
          {label}
        </SelectPrimitive.GroupLabel>
      ) : null}
      {children}
    </SelectPrimitive.Group>
  );
}

export function SelectValue(props: Omit<SelectPrimitive.Value.Props, "className">) {
  return <SelectPrimitive.Value data-slot="select-value" className="flex-1 truncate text-left" {...props} />;
}

export type SelectTriggerProps = Omit<SelectPrimitive.Trigger.Props, "className"> & {
  /** Placement only (margins, flex, width). */
  className?: string;
};

export function SelectTrigger({ className, children, ...props }: SelectTriggerProps) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        FIELD_SURFACE,
        CONTROL_SIZE.md.height,
        "flex cursor-pointer items-center justify-between gap-2 rounded-full pr-3 pl-4 whitespace-nowrap select-none data-placeholder:text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon render={<ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />} />
    </SelectPrimitive.Trigger>
  );
}

export function SelectContent({
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignItemWithTrigger = false,
  ...props
}: Omit<SelectPrimitive.Popup.Props, "className"> &
  Pick<SelectPrimitive.Positioner.Props, "align" | "side" | "sideOffset" | "alignItemWithTrigger">) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignItemWithTrigger={alignItemWithTrigger}
        className="isolate z-50"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(POPUP_SURFACE, "max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto")}
          {...props}
        >
          <SelectPrimitive.ScrollUpArrow className="flex w-full items-center justify-center py-1 [&_svg]:size-4">
            <ChevronUpIcon aria-hidden />
          </SelectPrimitive.ScrollUpArrow>
          <SelectPrimitive.List>{children}</SelectPrimitive.List>
          <SelectPrimitive.ScrollDownArrow className="flex w-full items-center justify-center py-1 [&_svg]:size-4">
            <ChevronDownIcon aria-hidden />
          </SelectPrimitive.ScrollDownArrow>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

export function SelectItem({ children, ...props }: Omit<SelectPrimitive.Item.Props, "className">) {
  return (
    <SelectPrimitive.Item data-slot="select-item" className={cn(MENU_ITEM, "pr-8")} {...props}>
      <SelectPrimitive.ItemText className="flex-1">{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2.5 flex items-center">
        <CheckIcon aria-hidden className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export function SelectSeparator(props: Omit<SelectPrimitive.Separator.Props, "className">) {
  return <SelectPrimitive.Separator data-slot="select-separator" className="-mx-1 my-1 h-px bg-border" {...props} />;
}

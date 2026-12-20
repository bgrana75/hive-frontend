"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { cn } from "cn";

import { CheckIcon } from "@/components/ui/icons";
import { MENU_ITEM, POPUP_SURFACE } from "@/components/ui/popup";

/**
 * A menu of actions opened from a trigger. The trigger is usually a Button:
 * <DropdownMenuTrigger render={<Button variant="ghost" size="icon" label={…} />}>.
 */
export const DropdownMenu = MenuPrimitive.Root;
export const DropdownMenuTrigger = MenuPrimitive.Trigger;

export function DropdownMenuContent({
  align = "start",
  side = "bottom",
  sideOffset = 4,
  ...props
}: Omit<MenuPrimitive.Popup.Props, "className"> &
  Pick<MenuPrimitive.Positioner.Props, "align" | "side" | "sideOffset">) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="isolate z-50" align={align} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(POPUP_SURFACE, "max-h-(--available-height) min-w-44 overflow-y-auto")}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

/** A labelled set of items. Base UI requires the label to sit inside its group, so it is a prop. */
export function DropdownMenuGroup({
  label,
  children,
  ...props
}: Omit<MenuPrimitive.Group.Props, "className"> & { label?: string }) {
  return (
    <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props}>
      {label ? (
        <MenuPrimitive.GroupLabel className="px-2.5 py-1.5 text-xs font-semibold text-muted-foreground">
          {label}
        </MenuPrimitive.GroupLabel>
      ) : null}
      {children}
    </MenuPrimitive.Group>
  );
}

export function DropdownMenuItem({
  destructive = false,
  ...props
}: Omit<MenuPrimitive.Item.Props, "className"> & { destructive?: boolean }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(MENU_ITEM, destructive && "text-destructive data-highlighted:text-destructive")}
      {...props}
    />
  );
}

export function DropdownMenuCheckboxItem({
  children,
  ...props
}: Omit<MenuPrimitive.CheckboxItem.Props, "className">) {
  return (
    <MenuPrimitive.CheckboxItem data-slot="dropdown-menu-checkbox-item" className={cn(MENU_ITEM, "pl-8")} {...props}>
      <MenuPrimitive.CheckboxItemIndicator className="absolute left-2.5 flex items-center">
        <CheckIcon aria-hidden />
      </MenuPrimitive.CheckboxItemIndicator>
      {children}
    </MenuPrimitive.CheckboxItem>
  );
}

export function DropdownMenuSeparator(props: Omit<MenuPrimitive.Separator.Props, "className">) {
  return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className="-mx-1 my-1 h-px bg-border" {...props} />;
}

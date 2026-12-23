"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { POPUP_SURFACE } from "./popup";

/**
 * A small panel anchored to a control (the vote weight control). Compose:
 * <Popover><PopoverTrigger render={<Button …/>} /><PopoverContent>…</PopoverContent></Popover>.
 * Same surface as menus and selects (popup.ts); closes on Escape and outside clicks.
 */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

export function PopoverContent({
  side = "bottom",
  align = "end",
  sideOffset = 6,
  ...props
}: Omit<PopoverPrimitive.Popup.Props, "className"> &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "sideOffset">) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner side={side} align={align} sideOffset={sideOffset} className="isolate z-50">
        <PopoverPrimitive.Popup data-slot="popover-content" className={`${POPUP_SURFACE} w-80 max-w-[calc(100vw-1.5rem)] p-3.5`} {...props} />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

export function PopoverTitle(props: Omit<PopoverPrimitive.Title.Props, "className">) {
  return <PopoverPrimitive.Title data-slot="popover-title" className="text-sm font-semibold" {...props} />;
}

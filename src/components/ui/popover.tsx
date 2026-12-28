"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import type { ReactNode, RefObject } from "react";

import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { POPUP_SURFACE } from "./popup";
import { PHONE_QUERY, useMediaQuery } from "./use-media-query";

/**
 * A small panel anchored to a control. Compose:
 * <Popover><PopoverTrigger render={<Button …/>} /><PopoverContent>…</PopoverContent></Popover>.
 * Same surface as menus and selects (popup.ts); closes on Escape and outside clicks.
 */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

/** Panel sizes: `md` a panel with controls (w-80); `sm` a few lines of facts, as wide as they are (a badge's details). */
const POPOVER_SIZE = {
  md: "w-80 max-w-[calc(100vw-1.5rem)] p-3.5",
  sm: "w-max max-w-64 px-3 py-2",
} as const;

export function PopoverContent({
  side = "bottom",
  align = "end",
  sideOffset = 6,
  size = "md",
  ...props
}: Omit<PopoverPrimitive.Popup.Props, "className"> &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "sideOffset"> & { size?: keyof typeof POPOVER_SIZE }) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner side={side} align={align} sideOffset={sideOffset} className="isolate z-50">
        <PopoverPrimitive.Popup data-slot="popover-content" className={`${POPUP_SURFACE} ${POPOVER_SIZE[size]}`} {...props} />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

export function PopoverTitle(props: Omit<PopoverPrimitive.Title.Props, "className">) {
  return <PopoverPrimitive.Title data-slot="popover-title" className="text-sm font-semibold" {...props} />;
}

export type PopoverSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The element the panel is placed against (desktop). */
  anchor: RefObject<Element | null>;
  /** The panel's heading (its accessible name too). */
  title: string;
  /** Focused when the panel opens; the first focusable element when not given. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Focused when it closes (the control that opened it). */
  finalFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
};

/**
 * A panel opened by a control: a popover next to `anchor` from the `sm` breakpoint up, a bottom
 * sheet on phones (in thumb reach). Controlled; closes on Escape and outside clicks or taps.
 */
export function PopoverSheet({ open, onOpenChange, anchor, title, initialFocus, finalFocus, children }: PopoverSheetProps) {
  const phone = useMediaQuery(PHONE_QUERY);
  if (phone) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent placement="sheet" initialFocus={initialFocus} finalFocus={finalFocus}>
          <DialogTitle>{title}</DialogTitle>
          {children}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={anchor} side="bottom" align="end" sideOffset={6} className="isolate z-50">
          <PopoverPrimitive.Popup
            data-slot="popover-content"
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            className={`${POPUP_SURFACE} flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3 p-3.5`}
          >
            <PopoverPrimitive.Title className="text-sm font-semibold">{title}</PopoverPrimitive.Title>
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

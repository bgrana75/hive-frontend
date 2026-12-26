"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { CloseIcon } from "@/components/ui/icons";
import { PHONE_QUERY, useMediaQuery } from "@/components/ui/use-media-query";

/**
 * A modal window. Compose: <Dialog><DialogTrigger render={<Button …/>} /><DialogContent>
 * <DialogHeader><DialogTitle/><DialogDescription/></DialogHeader> … <DialogFooter/></DialogContent></Dialog>
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const PLACEMENT = {
  center:
    "top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl p-6 transition-[opacity,scale] data-ending-style:scale-95 data-starting-style:scale-95",
  sheet:
    "inset-x-0 bottom-0 max-h-[85dvh] w-full rounded-t-xl border-b-0 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] transition-[opacity,translate] data-ending-style:translate-y-4 data-starting-style:translate-y-4",
  top:
    "inset-x-0 top-0 max-h-[100dvh] w-full rounded-b-xl border-t-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4 transition-[opacity,translate] data-ending-style:-translate-y-4 data-starting-style:-translate-y-4",
} as const;

/**
 * Where a dialog sits: each fixed placement is one entry of `PLACEMENT` (a new one is one more
 * entry there and nothing else); `adaptive` picks between two of them by screen size.
 */
export type DialogPlacement = keyof typeof PLACEMENT | "adaptive";

/**
 * `placement`: `center` (default); `sheet`, a bottom sheet for phones (full width, within thumb
 * reach, above the safe area; `PopoverSheet` uses it); `top`, a full-width panel from the top edge
 * for a field the keyboard would otherwise cover (the phone search sheet); or `adaptive`: the sheet
 * below 640px and the centred window from there (task dialogs that must not be cramped on a phone:
 * the wallet's).
 */
export function DialogContent({
  children,
  placement: requested = "center",
  ...props
}: Omit<DialogPrimitive.Popup.Props, "className"> & { placement?: DialogPlacement }) {
  const t = useTranslations("UI");
  const phone = useMediaQuery(PHONE_QUERY);
  const placement = requested === "adaptive" ? (phone ? "sheet" : "center") : requested;
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-overlay transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={`fixed z-50 flex flex-col gap-4 overflow-y-auto border border-border bg-popover text-popover-foreground outline-none duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 ${PLACEMENT[placement]}`}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          render={<Button variant="ghost" size="icon-sm" label={t("close")} className="absolute top-3 right-3" />}
        >
          <CloseIcon />
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader(props: Omit<ComponentProps<"div">, "className">) {
  return <div data-slot="dialog-header" className="flex flex-col gap-1.5 pr-8" {...props} />;
}

export function DialogFooter(props: Omit<ComponentProps<"div">, "className">) {
  return <div data-slot="dialog-footer" className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end" {...props} />;
}

export function DialogTitle(props: Omit<DialogPrimitive.Title.Props, "className">) {
  return <DialogPrimitive.Title data-slot="dialog-title" className="font-display text-lg leading-snug font-semibold" {...props} />;
}

export function DialogDescription(props: Omit<DialogPrimitive.Description.Props, "className">) {
  return <DialogPrimitive.Description data-slot="dialog-description" className="text-sm text-muted-foreground" {...props} />;
}

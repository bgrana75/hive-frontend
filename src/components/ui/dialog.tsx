"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { CloseIcon } from "@/components/ui/icons";

/**
 * A modal window. Compose: <Dialog><DialogTrigger render={<Button …/>} /><DialogContent>
 * <DialogHeader><DialogTitle/><DialogDescription/></DialogHeader> … <DialogFooter/></DialogContent></Dialog>
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ children, ...props }: Omit<DialogPrimitive.Popup.Props, "className">) {
  const t = useTranslations("UI");
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-overlay transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-popover p-6 text-popover-foreground outline-none transition-[opacity,scale] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0"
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
  return <DialogPrimitive.Title data-slot="dialog-title" className="text-lg leading-snug font-semibold" {...props} />;
}

export function DialogDescription(props: Omit<DialogPrimitive.Description.Props, "className">) {
  return <DialogPrimitive.Description data-slot="dialog-description" className="text-sm text-muted-foreground" {...props} />;
}

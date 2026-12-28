"use client";

import { useTranslations } from "next-intl";

import { CheckIcon, SpinnerIcon, WarningIcon } from "@/components/ui/icons";

import type { DraftSaveStatus } from "./use-post-draft";

/**
 * The composer's quiet auto-save line: "Saving…", "Draft saved", or, when the server could not take
 * it, that it is kept on this device. Nothing while the form is empty. A polite live region, so a
 * screen reader hears a change without being interrupted.
 */
export function DraftSaveStatusLine({ status }: { status: DraftSaveStatus }) {
  const t = useTranslations("PostComposer.drafts.status");
  const warn = status === "device" || status === "full";
  const Icon = status === "saving" ? SpinnerIcon : warn ? WarningIcon : CheckIcon;
  return (
    <p aria-live="polite" data-slot="draft-save-status" data-status={status} className="flex min-h-5 items-center gap-1.5 text-[13px] text-muted-foreground">
      {status === "idle" ? null : (
        <>
          <Icon aria-hidden className={status === "saving" ? "size-3.5 animate-spin" : "size-3.5"} />
          {t(status)}
        </>
      )}
    </p>
  );
}

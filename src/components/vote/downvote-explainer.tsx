"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** localStorage key: set once the viewer has confirmed the downvote explanation. */
export const DOWNVOTE_EXPLAINED_KEY = "vote:downvote-explained";

export function downvoteExplained(): boolean {
  try {
    return window.localStorage.getItem(DOWNVOTE_EXPLAINED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markDownvoteExplained(): void {
  try {
    window.localStorage.setItem(DOWNVOTE_EXPLAINED_KEY, "1");
  } catch {
    // Private mode: the explanation shows again next time, which is harmless.
  }
}

/**
 * Shown before a viewer's first downvote: what a downvote does on Hive. `action`: `continue` (then
 * the weight control opens on Downvote) or `downvote` (the downvote chosen in the control is sent).
 */
export function DownvoteExplainer({
  open,
  action = "continue",
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  action?: "continue" | "downvote";
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("Vote.downvoteExplainer");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("body")}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          <li>{t("pool")}</li>
          <li>{t("notLike")}</li>
          <li>{t("undo")}</li>
        </ul>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary">{t("cancel")}</Button>} />
          <Button
            variant="primary"
            onClick={() => {
              markDownvoteExplained();
              onConfirm();
            }}
          >
            {t(action === "downvote" ? "confirm" : "continue")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

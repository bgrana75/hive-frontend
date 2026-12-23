"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ReactionControl } from "@/components/content/reaction-control";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReblogIcon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format-count";

export type ReblogControlProps = {
  /** Whether the viewer reblogged the post (the optimistic value while sending). */
  reblogged: boolean;
  /** Reblogs including the viewer's own change; null: no count (a post outside our index), the button alone. */
  count: number | null;
  onToggle?: () => void;
  /** True while the reblog is being sent: the button ignores clicks, focus stays. */
  pending?: boolean;
  /** Who reblogged (built, not yet approved): the count opens this list. Loaded only when opened. */
  rebloggersPanel?: ReactNode;
  rebloggersOpen?: boolean;
  onRebloggersOpenChange?: (open: boolean) => void;
  /** The first-reblog confirmation (`ReblogExplainer`), rendered with the control. */
  explainer?: ReactNode;
};

/**
 * The Reblog control on posts (built, not yet approved): the reblog icon shares the post with the
 * viewer's followers or undoes it (pressed once reblogged), the count beside it opens who reblogged,
 * in the one `ReactionControl` (quiet tone, the action row's colour). Without a count it is the
 * icon alone. Presentational: `useReblogControl` owns the state and the chain call.
 */
export function ReblogControl({ reblogged, count, onToggle, pending = false, rebloggersPanel, rebloggersOpen = false, onRebloggersOpenChange, explainer }: ReblogControlProps) {
  const t = useTranslations("Reblog");
  const locale = useLocale();
  const button = (
    <Button
      variant={count === null ? "ghost" : "reaction"}
      size="icon"
      label={t("label")}
      aria-pressed={reblogged}
      aria-busy={pending || undefined}
      disabled={pending}
      focusableWhenDisabled
      onClick={onToggle}
      data-slot="reblog-button"
    >
      <ReblogIcon strokeWidth={reblogged ? 2.6 : 2} />
    </Button>
  );
  if (count === null) {
    return (
      <>
        {button}
        {explainer}
      </>
    );
  }
  return (
    <ReactionControl
      tone="quiet"
      label={t("group")}
      active={reblogged}
      busy={pending}
      leading={button}
      count={formatCount(count, locale)}
      countLabel={t("open", { count })}
      list={
        rebloggersPanel
          ? { open: rebloggersOpen, onOpenChange: (open) => onRebloggersOpenChange?.(open), title: t("rebloggers.title", { count }), panel: rebloggersPanel }
          : undefined
      }
    >
      {explainer}
    </ReactionControl>
  );
}

/** Shown before the viewer's first reblog in this browser: what a reblog does. Confirming reblogs. */
export function ReblogExplainer({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  const t = useTranslations("Reblog.explainer");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("body")}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          <li>{t("followers")}</li>
          <li>{t("public")}</li>
          <li>{t("undo")}</li>
        </ul>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary">{t("cancel")}</Button>} />
          <Button variant="primary" onClick={onConfirm}>
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

/**
 * The one quiet "… hidden · Show" row that folds content in a list: automated accounts' comments,
 * comments and snaps by accounts the viewer mutes. `label` says what is folded (and that it is
 * shown, when `expanded`); the button shows or folds it again.
 */
export function FoldRow({ label, expanded, onToggle }: { label: ReactNode; expanded: boolean; onToggle: () => void }) {
  const t = useTranslations("Fold");
  return (
    <p className="flex items-center gap-1 text-[13px] text-muted-foreground">
      {label}
      <span aria-hidden>·</span>
      <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={onToggle}>
        {t(expanded ? "hide" : "show")}
      </Button>
    </p>
  );
}

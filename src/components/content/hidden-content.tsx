"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { HiddenIcon } from "@/components/ui/icons";
import { SHARED_MUTE_LISTS, type ContentVisibility } from "@/domain/content/content";

export type HiddenContentProps = {
  visibility: ContentVisibility;
  /** Which notice: the post page's (larger, says "post") or a comment's (one line). */
  kind: "post" | "comment";
  children: ReactNode;
};

/**
 * Content that moderation or an NSFW mark asks us not to show by default: a notice that says why,
 * in plain facts, and a button that shows it anyway. Content that is not hidden renders as is.
 * The decision (`visibility`) is made once, by `visibilityOf` in the DAL mapper.
 */
export function HiddenContent({ visibility, kind, children }: HiddenContentProps) {
  const t = useTranslations("Content.hidden");
  const [shown, setShown] = useState(false);
  if (!visibility.hidden || shown) return children;

  return (
    <div
      data-slot="hidden-content"
      data-kind={kind}
      className={`flex flex-col gap-2 rounded-lg border border-dashed border-border text-muted-foreground ${kind === "post" ? "px-4 py-3.5" : "px-3 py-2"}`}
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <HiddenIcon aria-hidden className="size-4 shrink-0" />
        {t(`${kind}.title`)}
      </p>
      <ul className="flex flex-col gap-0.5 text-[13px] leading-relaxed">
        {visibility.reasons.map((reason) => (
          <li key={reason}>{t(`reasons.${reason}`, { lists: SHARED_MUTE_LISTS.join(", ") })}</li>
        ))}
      </ul>
      <div>
        <Button variant="secondary" size="sm" onClick={() => setShown(true)}>
          {t(`${kind}.show`)}
        </Button>
      </div>
    </div>
  );
}

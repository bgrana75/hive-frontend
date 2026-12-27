"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

/**
 * How far each use cuts, and its button: a watch page's description (a few lines, the row's small
 * button) or a snap in a list (10 of its 20px lines, the quiet row's button, X-like).
 */
const CLAMP = {
  description: { height: "max-h-36", button: "sm", place: "" },
  snap: { height: "max-h-50", button: "quiet", place: "-ml-2" },
} as const;

export type ClampSize = keyof typeof CLAMP;

/** Whether content of `scrollHeight` is cut by a box of `clientHeight` (a pixel of rounding allowed). */
export const isCut = (scrollHeight: number, clientHeight: number): boolean => scrollHeight > clientHeight + 1;

/**
 * Content cut to a few lines' height with "Show more" under it, and "Show less" once open (a watch
 * page's description, long snaps in lists; never on a snap's own page). The button appears only
 * when the content is taller than the cut; the cut fades out (`.hc-fade-bottom`). The content is in
 * the page whole (search engines, find in page), only its height is limited. The cut is measured
 * before paint, so a restored list does not move when the button appears; opening one only grows
 * that item downwards.
 */
export function ClampedContent({ children, size = "description" }: { children: ReactNode; size?: ClampSize }) {
  const t = useTranslations("UI.clamped");
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const look = CLAMP[size];

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      if (!open) setOverflows(isCut(element.scrollHeight, element.clientHeight));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [open]);

  const cut = !open && overflows;
  return (
    <div data-slot="clamped-content" data-size={size} className="flex flex-col items-start gap-1">
      <div ref={box} id={id} className={open ? "w-full" : `${look.height} w-full overflow-hidden ${cut ? "hc-fade-bottom" : ""}`}>
        {children}
      </div>
      {overflows || open ? (
        <span className={look.place}>
          <Button variant="ghost" size={look.button} aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
            {open ? t("less") : t("more")}
          </Button>
        </span>
      ) : null}
    </div>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

/**
 * Content cut to a few lines' height with "Show more" under it, and "Show less" once open (a watch
 * page's description). The button appears only when the content is taller than the cut; the cut
 * fades out (`.hc-fade-bottom`). The content is in the page whole (search engines, find in page),
 * only its height is limited.
 */
export function ClampedContent({ children }: { children: ReactNode }) {
  const t = useTranslations("UI.clamped");
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (!open) setOverflows(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [open]);

  const cut = !open && overflows;
  return (
    <div data-slot="clamped-content" className="flex flex-col items-start gap-1">
      <div ref={box} id={id} className={open ? "w-full" : `max-h-36 w-full overflow-hidden ${cut ? "hc-fade-bottom" : ""}`}>
        {children}
      </div>
      {overflows || open ? (
        <Button variant="ghost" size="sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
          {open ? t("less") : t("more")}
        </Button>
      ) : null}
    </div>
  );
}

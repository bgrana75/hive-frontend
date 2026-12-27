"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { planTextClamp, type ClampBlock } from "@/lib/text-clamp";

/**
 * How each use cuts, and its button:
 * - description (a watch page's): by height, a few lines, the row's small button;
 * - snap (long snaps in lists, X-like): by its TEXT only, 10 lines (`planTextClamp`): pictures,
 *   video facades and embeds never count and are never sliced; the quiet row's button. Until it
 *   is measured (the server's HTML) a generous cap keeps a very long snap from filling the screen
 *   without cutting a snap's usual picture (at most 32rem tall).
 */
const CLAMP = {
  description: { by: "height", height: "max-h-36", button: "sm", place: "" },
  snap: { by: "text", lines: 10, height: "max-h-160", button: "quiet", place: "-ml-2" },
} as const;

export type ClampSize = keyof typeof CLAMP;

/** Whether content of `scrollHeight` is cut by a box of `clientHeight` (a pixel of rounding allowed). */
export const isCut = (scrollHeight: number, clientHeight: number): boolean => scrollHeight > clientHeight + 1;

/** What counts as media in a rendered body: pictures, video facades and the players they become. */
const MEDIA = "img, .hc-embed, .hc-video-frame, iframe, video";
/** Marks the blocks this component styled, so it can undo them. */
const STYLED = "data-clamp";

/** A rendered body's top-level blocks measured for `planTextClamp`: their text height without their media. */
function measureBlocks(blocks: readonly HTMLElement[]): ClampBlock[] {
  return blocks.map((block) => {
    const media = block.matches(MEDIA) ? [block] : [...block.querySelectorAll<HTMLElement>(MEDIA)].filter((item) => !item.parentElement?.closest(MEDIA));
    if (media.length === 0) return { text: block.getBoundingClientRect().height, media: false };
    let words = block.textContent ?? "";
    for (const item of media) words = words.replace(item.textContent ?? "", "");
    if (words.trim() === "") return { text: 0, media: true };
    const mediaHeight = media.reduce((sum, item) => sum + item.getBoundingClientRect().height, 0);
    return { text: Math.max(0, block.getBoundingClientRect().height - mediaHeight), media: true };
  });
}

function unstyle(blocks: readonly HTMLElement[]) {
  for (const block of blocks) {
    if (!block.hasAttribute(STYLED)) continue;
    block.removeAttribute(STYLED);
    block.style.removeProperty("display");
    block.style.removeProperty("max-height");
    block.style.removeProperty("overflow");
    block.classList.remove("hc-fade-bottom");
  }
}

/**
 * Content cut with "Show more" under it, and "Show less" once open (a watch page's description, long
 * snaps in lists; never on a snap's own page). The button appears only when there is more to show;
 * a cut fades out (`.hc-fade-bottom`). The content is in the page whole (search engines, find in
 * page), only hidden or clipped. The cut is measured before paint, so a restored list does not move
 * when the button appears; opening one only grows that item downwards.
 */
export function ClampedContent({ children, size = "description" }: { children: ReactNode; size?: ClampSize }) {
  const t = useTranslations("UI.clamped");
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const [measured, setMeasured] = useState(false);
  const look = CLAMP[size];

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const body = look.by === "text" ? (element.querySelector<HTMLElement>(".hive-content") ?? element) : null;
    const blocks = () => (body ? [...body.children].filter((child): child is HTMLElement => child instanceof HTMLElement) : []);
    const measure = () => {
      if (!body) {
        if (!open) setOverflows(isCut(element.scrollHeight, element.clientHeight));
        return;
      }
      const all = blocks();
      unstyle(all);
      setMeasured(true);
      if (open || look.by !== "text") return;
      const line = parseFloat(getComputedStyle(body).lineHeight) || 20;
      const plan = planTextClamp(measureBlocks(all), look.lines * line, line);
      setOverflows(plan !== null);
      plan?.forEach((step, index) => {
        const block = all[index];
        if (step.kind === "show") return;
        block.setAttribute(STYLED, "");
        if (step.kind === "hide") block.style.display = "none";
        else {
          block.style.maxHeight = `${step.height}px`;
          block.style.overflow = "hidden";
          block.classList.add("hc-fade-bottom");
        }
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(body ?? element);
    if (!body) for (const child of element.children) observer.observe(child);
    return () => {
      observer.disconnect();
      unstyle(blocks());
    };
  }, [open, look]);

  const cut = !open && overflows;
  const boxClass =
    open ? "w-full" : look.by === "text" ? `w-full ${measured ? "" : `${look.height} overflow-hidden`}` : `${look.height} w-full overflow-hidden ${cut ? "hc-fade-bottom" : ""}`;
  return (
    <div data-slot="clamped-content" data-size={size} className="flex flex-col items-start gap-1">
      <div ref={box} id={id} className={boxClass}>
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

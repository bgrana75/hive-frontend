"use client";

import { useLayoutEffect, useRef } from "react";

import { KEYFRAMES, MOTION, play } from "@/lib/motion";

import { rollColumns } from "./rolling-count-columns";

export type CountRoll = {
  /** Up: the new digits come from below (a count going up); down: from above. */
  direction: "up" | "down";
  /** The text shown before. */
  from: string;
  /** Changes with every roll (a roll plays once per id, never again when the page is shown again). */
  id: number;
};

/**
 * A count that rolls to its new value: the characters that changed (`rollColumns`) slide in, the
 * rest stay still. `text` is already formatted (the caller's formatter: `formatCount`); `roll` says
 * when and which way, so a count that changes for any other reason (the server's state arriving, a
 * rollback) just changes. No layout shift beyond the new text's own width (tabular figures);
 * nothing moves under reduced motion (`play`). Decorative: the caller names the count.
 */
export function RollingCount({ text, roll }: { text: string; roll: CountRoll | null }) {
  const root = useRef<HTMLSpanElement>(null);
  const played = useRef(roll?.id ?? null);
  const columns = rollColumns(roll?.from ?? text, text);

  useLayoutEffect(() => {
    // Effects run again when a kept page is shown again (React Activity): a roll plays once.
    if (!roll || played.current === roll.id) return;
    played.current = roll.id;
    const frames = roll.direction === "up" ? KEYFRAMES.rollUp : KEYFRAMES.rollDown;
    for (const column of root.current?.querySelectorAll<HTMLElement>("[data-changed]") ?? []) play(column, frames, MOTION.roll);
  }, [roll]);

  return (
    <span ref={root} className="inline-flex overflow-hidden" data-slot="rolling-count">
      {columns.map(({ char, changed }, index) => (
        <span key={`${columns.length - index}`} className="inline-block whitespace-pre" data-changed={changed && roll ? "" : undefined}>
          {char}
        </span>
      ))}
    </span>
  );
}

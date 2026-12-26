"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

import { KEYFRAMES, MOTION, play } from "@/lib/motion";

/**
 * The small pop (MOTION.popSmall: no burst) on `ref` each time `pops` goes up: the Save icon when
 * the reader saves, the vote arrow when the reader votes. Counted by the caller from the reader's own
 * press, never from state arriving (the viewer batch, a rollback), so nothing pops on its own.
 * Nothing under reduced motion (`play`).
 */
export function usePop(ref: RefObject<HTMLElement | null>, pops: number): void {
  const played = useRef(pops);
  useLayoutEffect(() => {
    if (pops === played.current) return;
    played.current = pops;
    play(ref.current, KEYFRAMES.popSmall, MOTION.popSmall);
  }, [ref, pops]);
}

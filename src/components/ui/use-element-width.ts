"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * The content width of an element in CSS pixels, kept up to date with a ResizeObserver; 0 on the
 * server, before mount and where ResizeObserver is missing. For what CSS cannot decide (the
 * contents of a portalled menu that mirror a container query: the action row's More menu).
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

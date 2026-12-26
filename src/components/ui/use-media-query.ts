"use client";

import { useSyncExternalStore } from "react";

/** Below the `sm` breakpoint (640px): phones. */
export const PHONE_QUERY = "(max-width: 639.98px)";

/** From the `lg` breakpoint (1024px): laptops and wider. */
export const LG_UP_QUERY = "(min-width: 1024px)";

/**
 * Whether a media query matches, following changes. False on the server, while hydrating and
 * where `matchMedia` is missing, so the first render is always the desktop variant.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}

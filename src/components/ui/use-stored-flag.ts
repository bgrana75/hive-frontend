"use client";

import { useCallback, useSyncExternalStore } from "react";

const CHANGE_EVENT = "storedflagchange";

/** This page's copy, for when storage is unavailable (private mode): the choice then lasts until the page is left. */
const memory = new Map<string, boolean>();

function read(key: string, fallback: boolean): boolean {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored !== null) return stored === "1";
  } catch {
    // Fall through to this page's copy.
  }
  return memory.get(key) ?? fallback;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * A yes/no UI choice remembered on this device (localStorage `key`, "1" / "0"), for choices that
 * change nothing on the server and nothing above the fold (a navigation group folded away). The
 * server and hydration see `fallback`; the stored value follows right after. Other tabs follow too.
 */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, fallback),
    () => fallback,
  );
  const set = useCallback(
    (next: boolean) => {
      memory.set(key, next);
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // Storage unavailable: `memory` keeps it for this page.
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );
  return [value, set];
}

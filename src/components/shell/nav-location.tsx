"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Where the shell's navigation thinks the page is. Normally the URL's pathname; a page whose URL
 * does not say its section sets another with `<NavLocation path=… />` while it is mounted (a snap
 * on the shared permalink `/@author/permlink` highlights Snaps, not Posts).
 */
let override: string | null = null;
const listeners = new Set<() => void>();

function setOverride(path: string | null) {
  override = path;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Rendered by a page: the navigation highlights `path` until the page unmounts. */
export function NavLocation({ path }: { path: string }) {
  useLayoutEffect(() => {
    setOverride(path);
    return () => setOverride(null);
  }, [path]);
  return null;
}

/** The pathname the navigation matches against: the page's `NavLocation`, else the URL's. */
export function useNavPathname(): string {
  const pathname = usePathname();
  const location = useSyncExternalStore(subscribe, () => override, () => null);
  return location ?? pathname;
}

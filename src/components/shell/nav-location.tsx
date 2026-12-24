"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { withoutLocale } from "@/i18n/locales";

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

/**
 * The pathname the navigation matches against: the page's `NavLocation`, else the URL's. Without
 * the locale segment: a prerendered shell renders under the proxy's rewrite (`/en/snaps`) while the
 * browser sees `/snaps`, and hydration keeps the server's attributes, so both must match the same.
 */
export function useNavPathname(): string {
  const pathname = usePathname();
  const location = useSyncExternalStore(subscribe, () => override, () => null);
  return location ?? withoutLocale(pathname);
}

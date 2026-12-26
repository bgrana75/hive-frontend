"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";

import type { Section } from "@/components/ui/nav";
import { withoutLocale } from "@/i18n/locales";

import { SECTION_ITEMS } from "./nav-items";

/**
 * Where the shell's navigation thinks the page is. Normally the URL's pathname; a page that names
 * its section (`PageLayout section`, or `<NavSection>` where only the page's data says it: a snap
 * on the shared permalink `/@author/permlink` is Snaps, a video post's watch page Videos) moves it
 * to that section's home while it is mounted, so the section switch, the left navigation and the
 * phone tab bar all mark the section. A client effect: the prerendered shell stays static.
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

/**
 * The path the navigation matches for a page of `section`: the section's home, or null for Posts,
 * the default, which the URL already says (and whose home would mark the feed entries).
 */
export function sectionLocation(section: Section): string | null {
  if (section === "posts") return null;
  return SECTION_ITEMS.find((item) => item.section === section)?.href ?? null;
}

/** Rendered by a page: the navigation marks `section` until the page unmounts. */
export function NavSection({ section }: { section: Section }) {
  const path = sectionLocation(section);
  useLayoutEffect(() => {
    if (path === null) return;
    setOverride(path);
    return () => setOverride(null);
  }, [path]);
  return null;
}

/**
 * The pathname the navigation matches against: the page's `NavSection`, else the URL's. Without
 * the locale segment: a prerendered shell renders under the proxy's rewrite (`/en/snaps`) while the
 * browser sees `/snaps`, and hydration keeps the server's attributes, so both must match the same.
 */
export function useNavPathname(): string {
  const pathname = usePathname();
  const location = useSyncExternalStore(subscribe, () => override, () => null);
  return location ?? withoutLocale(pathname);
}

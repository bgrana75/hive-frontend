"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useSession } from "@/components/auth/session-provider";
import { listId, PUBLIC_LIST, type RememberedList } from "@/lib/list-memory";

import { historyEntryKey, listMemory } from "./history-entry";

export type RememberedStateOptions<T> = {
  /** A per-user list (Following, For you, Saved, notifications): remembered for its account only. */
  personal?: boolean;
  /** How many pages `value` holds: a list over `LIST_MEMORY.maxPages` is not remembered. */
  pages: (value: T) => number;
};

const noSubscription = () => () => {};

/**
 * `useState` for a list that has loaded pages: what every Load-more list keeps its pages in, so
 * that one mechanism decides what comes back.
 *
 * - **Back / forward** to the page shows the list exactly as it was left (the same pages in the
 *   same order, even for a ranked feed that would rank differently now) at the same scroll
 *   position. While Next.js keeps the page alive (React Activity, the last few pages) that is its
 *   own state; after that, or after a reload, it comes from the list memory of that history entry
 *   (`src/lib/list-memory.ts`, the tab's sessionStorage), written whenever the page is left.
 * - **A new visit** (a link, Home in the menu, the tab again) starts from `initial` at the top:
 *   the router's `bfcacheId` changes on every push or replace navigation and a new history entry
 *   has no memory.
 *
 * `key` names the list within its page (kind, scope, sort, filters); the language is added, and the account for
 * `personal` lists, whose memory is never read while the session is unknown or for anyone else.
 */
export function useRememberedState<T>(key: string, initial: T, { personal = false, pages }: RememberedStateOptions<T>) {
  const { bfcacheId } = useRouter();
  // The language is part of the identity: switching it reloads the page, which must not bring back
  // a list written for the other one.
  const listKey = `${useLocale()}:${key}`;
  const session = useSession();
  const viewer = personal ? (session === undefined ? undefined : (session?.account ?? null)) : PUBLIC_LIST;

  // The memory of the entry the tab is on. Read while rendering, so a page coming back after the
  // router let it go renders the remembered list at once; never while hydrating (the server had
  // none), which re-renders right after with it.
  const remembered = useSyncExternalStore(
    noSubscription,
    () => {
      const entry = historyEntryKey();
      return entry === null || viewer === undefined ? null : listMemory().read<T>(listId(entry, viewer, listKey));
    },
    () => null,
  );

  // The list's own changes since this visit began: valid for this visit (`bfcacheId`) and list only.
  // The reader is part of it: after a logout or another login, a page Next.js kept alive shows the
  // server's list, never the previous account's (a session still loading matches any reader).
  const [own, setOwn] = useState<{ visit: string; key: string; viewer: string | null | undefined; value: T | null; mounted: boolean }>(() => ({
    visit: bfcacheId,
    key: listKey,
    viewer,
    value: null,
    mounted: true,
  }));
  const sameReader = own.viewer === undefined || own.viewer === viewer;
  const sameVisit = own.visit === bfcacheId && own.key === listKey && sameReader;
  // A new visit on a page Next.js kept alive (Home clicked again) never shows the old memory.
  const restored: RememberedList<T> | null = sameVisit && own.mounted ? remembered : null;
  const value: T = sameVisit && own.value !== null ? own.value : (restored?.value ?? initial);
  // Once a visit or list changes, the memory read at mount no longer applies to this instance
  // (state adjusted while rendering, as React recommends for state derived from props).
  if (!sameVisit) setOwn({ visit: bfcacheId, key: listKey, viewer, value: null, mounted: false });
  else if (own.viewer !== viewer) setOwn({ ...own, viewer });

  // What is showing, for the stable setter and for saving on the way out.
  const latest = useRef({ visit: bfcacheId, key: listKey, viewer, value, pages });
  useLayoutEffect(() => {
    latest.current = { visit: bfcacheId, key: listKey, viewer, value, pages };
  });

  // Stable, like useState's setter; it applies to the visit and list being shown when it runs.
  const setValue = useCallback((next: T | ((current: T) => T)) => {
    const shown = latest.current;
    setOwn((current) => {
      const own = current.visit === shown.visit && current.key === shown.key && current.viewer === shown.viewer ? current : null;
      const base = own?.value ?? shown.value;
      const updated = typeof next === "function" ? (next as (current: T) => T)(base) : next;
      return { visit: shown.visit, key: shown.key, viewer: shown.viewer, value: updated, mounted: own?.mounted ?? false };
    });
  }, []);


  // The history entry this visit belongs to. Shown again on another entry (a link to a page Next.js
  // kept alive, which does not always get a new `bfcacheId`) is a new visit: start over at the top,
  // before the browser paints. On the same entry (back / forward) the visit goes on.
  const visitEntry = useRef<string | null>(null);
  useLayoutEffect(() => {
    const entry = historyEntryKey(true);
    if (visitEntry.current === null || entry === null || entry === visitEntry.current) {
      visitEntry.current = entry;
      return;
    }
    visitEntry.current = entry;
    const { visit, key, viewer: reader } = latest.current;
    setOwn({ visit, key, viewer: reader, value: null, mounted: false });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  // Back to where the reader was, once per remembered list, after it has rendered.
  const scrolledFor = useRef<RememberedList<T> | null>(null);
  useLayoutEffect(() => {
    if (!restored || scrolledFor.current === restored || own.value !== null) return;
    scrolledFor.current = restored;
    window.scrollTo({ top: restored.scrollY, behavior: "instant" });
  }, [restored, own.value]);

  // Remember the list whenever the page is left: hidden by the router (Activity runs effect
  // clean-ups), unmounted, or the document unloaded. The scroll position is the last one seen
  // while the page was showing. Layout effects: their clean-up runs in the navigation's commit,
  // before the next page's scroll to the top can reach the listener.
  useLayoutEffect(() => {
    const entry = historyEntryKey(true);
    if (entry === null) return;
    let scrollY = window.scrollY;
    const onScroll = () => {
      scrollY = window.scrollY;
    };
    const save = () => {
      const { value: shown, pages: count, viewer: who } = latest.current;
      if (who === undefined) return;
      listMemory().write(listId(entry, who, listKey), shown, count(shown), scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [listKey, bfcacheId]);

  return [value, setValue] as const;
}

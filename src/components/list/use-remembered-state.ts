"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useSession } from "@/components/auth/session-provider";
import { listId, PUBLIC_LIST, type RememberedList } from "@/lib/list-memory";

import { historyEntryKey, listMemory } from "./history-entry";
import { readListScroll, restoreListScroll } from "./scroll-anchor";

export type RememberedStateOptions<T> = {
  /** A per-user list (Following, For you, Saved, notifications): remembered for its account only. */
  personal?: boolean;
  /** How many pages `value` holds: a list over `LIST_MEMORY.maxPages` is not remembered. */
  pages: (value: T) => number;
};

const noSubscription = () => () => {};
const currentEntry = () => historyEntryKey();
const noEntry = () => null;

/** What the list did itself: valid only for the visit, list, reader and history entry it was made on. */
type Own<T> = { visit: string; key: string; viewer: string | null | undefined; entry: string | null; value: T };

/**
 * `useState` for a list that has loaded pages: what every Load-more list keeps its pages in, so
 * that one mechanism decides what comes back. The rule is per browser-history entry:
 *
 * - **Back / forward** to an entry shows the list exactly as it was left there (the same pages in
 *   the same order, even for a ranked feed that would rank differently now) at the same scroll
 *   position. While Next.js keeps the page alive (React Activity, the last few pages) that is this
 *   instance's own state; after that, after a reload, or when the kept page was since used on
 *   another entry, it is the list memory of that entry (`src/lib/list-memory.ts`, the tab's
 *   sessionStorage), written whenever the page is left.
 * - **A new visit** (a link, Home in the menu, the tab again) is a new history entry, which has no
 *   memory, or a replace on the same entry, which changes the router's `bfcacheId`: it starts from
 *   `initial`, at the top.
 *
 * `key` names the list within its page (kind, scope, sort, filters); the language is added (a
 * language switch reloads the page), and the account for `personal` lists, whose memory is never
 * read while the session is unknown or for anyone else, and whose state never outlives its reader.
 */
export function useRememberedState<T>(key: string, initial: T, { personal = false, pages }: RememberedStateOptions<T>) {
  const { bfcacheId } = useRouter();
  const listKey = `${useLocale()}:${key}`;
  const session = useSession();
  const viewer = personal ? (session === undefined ? undefined : (session?.account ?? null)) : PUBLIC_LIST;

  // The entry the tab is on, and that entry's memory of this list. Read while rendering, so a page
  // coming back renders the remembered list at once; never while hydrating (the server had none),
  // which re-renders right after with it. (During a push the render still sees the entry being
  // left; React renders again if it changed by the commit.)
  const entry = useSyncExternalStore(noSubscription, currentEntry, noEntry);
  const remembered = useSyncExternalStore(
    noSubscription,
    () => (entry === null || viewer === undefined ? null : listMemory().read<T>(listId(entry, viewer, listKey))),
    () => null,
  );

  const [own, setOwn] = useState<Own<T> | null>(null);
  // A replace on this entry (`bfcacheId` changed, e.g. Home pressed on Home) is a new visit: the
  // entry's memory, written by the old visit, no longer applies until the reader leaves the entry.
  const [freshOn, setFreshOn] = useState<{ visit: string; entry: string | null } | null>(null);
  const [seenVisit, setSeenVisit] = useState({ visit: bfcacheId, entry });
  if (seenVisit.visit !== bfcacheId || seenVisit.entry !== entry) {
    setSeenVisit({ visit: bfcacheId, entry });
    if (seenVisit.visit !== bfcacheId && seenVisit.entry === entry) setFreshOn({ visit: bfcacheId, entry });
  }

  const sameReader = (reader: string | null | undefined) => reader === undefined || viewer === undefined || reader === viewer;
  const ownValid =
    own !== null && own.visit === bfcacheId && own.key === listKey && sameReader(own.viewer) && (own.entry === null || entry === null || own.entry === entry);
  const memoryOff = freshOn !== null && freshOn.visit === bfcacheId && freshOn.entry === entry;
  const restored: RememberedList<T> | null = ownValid || memoryOff ? null : remembered;
  const value: T = ownValid ? own.value : (restored?.value ?? initial);

  // What is showing, for the stable setter and for saving on the way out.
  const latest = useRef({ visit: bfcacheId, key: listKey, viewer, value, pages });
  useLayoutEffect(() => {
    latest.current = { visit: bfcacheId, key: listKey, viewer, value, pages };
  });

  // Stable, like useState's setter; it applies to the visit, list and entry showing when it runs.
  const setValue = useCallback((next: T | ((current: T) => T)) => {
    const shown = latest.current;
    const now = historyEntryKey(true);
    setOwn((current) => {
      const mine = current !== null && current.visit === shown.visit && current.key === shown.key && current.viewer === shown.viewer && current.entry === now;
      const base = mine ? current.value : shown.value;
      const updated = typeof next === "function" ? (next as (current: T) => T)(base) : next;
      return { visit: shown.visit, key: shown.key, viewer: shown.viewer, entry: now, value: updated };
    });
  }, []);

  // A page Next.js kept alive, shown again. On another entry with nothing remembered there (a link
  // to it), Next.js leaves the scroll where it was when the page is still in view: go to the top.
  // On the same entry (back / forward) with the list still its own, put the reader back on the card
  // saved when the page was hidden: without the Navigation API (Safari before 26.2) the browser's
  // own scroll restore lands before pictures settle, hundreds of pixels off on snaps.
  const shownEntry = useRef<string | null>(null);
  useLayoutEffect(() => {
    const now = historyEntryKey(true);
    const before = shownEntry.current;
    if (before === null || now === null || restored) return;
    if (now !== before) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const { key, viewer: reader } = latest.current;
    const saved = reader === undefined ? null : listMemory().read<T>(listId(now, reader, key));
    if (saved) return restoreListScroll(saved.scroll);
    // Runs on mount and on every reveal only (no dependencies are read on purpose).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    shownEntry.current = historyEntryKey(true);
  });

  // Back to where the reader was, once per remembered list, after it has rendered.
  const scrolledFor = useRef<RememberedList<T> | null>(null);
  useLayoutEffect(() => {
    if (!restored || scrolledFor.current === restored) return;
    scrolledFor.current = restored;
    return restoreListScroll(restored.scroll);
  }, [restored]);

  // Remember the list whenever the page is left: hidden by the router (Activity runs effect
  // clean-ups), unmounted, or the document unloaded; also when the list changes in place (a filter
  // pushed with the scroll kept). The scroll position is the last one seen while it was showing.
  // Layout effects: their clean-up runs in the navigation's commit, before the next page's scroll
  // to the top can reach the listener.
  useLayoutEffect(() => {
    const at = historyEntryKey(true);
    if (at === null) return;
    // The position on every scroll; the item at the top once per frame at most. Never read at the
    // clean-up, when the page may already be hidden: an item read at another position than the
    // last one is dropped, and the position alone is kept.
    let scroll = readListScroll();
    let y = scroll.y;
    let frame: number | null = null;
    const onScroll = () => {
      y = window.scrollY;
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        scroll = readListScroll();
      });
    };
    // A press inside the list (opening a card): remember that card, as it is on screen now.
    const onPress = (event: MouseEvent) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      scroll = readListScroll(event.target);
      y = scroll.y;
    };
    const save = () => {
      const { value: shown, pages: count, viewer: who } = latest.current;
      if (who === undefined) return;
      const where = scroll.y === y ? scroll : { y, anchor: null };
      listMemory().write(listId(at, who, listKey), shown, count(shown), where);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onPress, { capture: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onPress, { capture: true });
      window.removeEventListener("pagehide", save);
      if (frame !== null) cancelAnimationFrame(frame);
      save();
    };
  }, [listKey, bfcacheId]);

  return [value, setValue] as const;
}

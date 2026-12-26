"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useSession } from "@/components/auth/session-provider";
import { isStaleList, listId, PUBLIC_LIST, type RememberedList } from "@/lib/list-memory";

import { historyEntryKey, listMemory, samePageVisitCount, subscribeSamePageVisits } from "./history-entry";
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
const noVisits = () => 0;

/** The entry's memory of the list exists but is older than `LIST_MEMORY.maxAgeMs`. */
const STALE = "stale" as const;

/** What the list did itself: valid only for the visit, list, reader and history entry it was made on. */
type Own<T> = { visit: string; seq: number; key: string; viewer: string | null | undefined; entry: string | null; value: T; loadedAt: number };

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
 *   memory, or a replace on the same entry, which changes the router's `bfcacheId`, or a link to
 *   the page the tab is already on (`samePageVisitCount`): it starts from `initial`, at the top.
 * - **A reload** starts fresh: the reloaded entry's memory is forgotten as the document starts
 *   (`forgetReloadedEntry`).
 * - **Too old:** a list whose first page came longer ago than `LIST_MEMORY.maxAgeMs` is never shown
 *   again as current. Coming back to it (back / forward, a kept page shown again) starts over at
 *   the top and asks the server for the page again (`router.refresh`), since even the page Next.js
 *   kept is that old. While the page stays on screen nothing changes (no polling).
 *
 * `key` names the list within its page (kind, scope, sort, filters); the language is added (a
 * language switch reloads the page), and the account for `personal` lists, whose memory is never
 * read while the session is unknown or for anyone else, and whose state never outlives its reader.
 */
export function useRememberedState<T>(key: string, initial: T, { personal = false, pages }: RememberedStateOptions<T>) {
  const router = useRouter();
  const { bfcacheId } = router;
  const listKey = `${useLocale()}:${key}`;
  const session = useSession();
  const viewer = personal ? (session === undefined ? undefined : (session?.account ?? null)) : PUBLIC_LIST;

  // The entry the tab is on, and that entry's memory of this list. Read while rendering, so a page
  // coming back renders the remembered list at once; never while hydrating (the server had none),
  // which re-renders right after with it. (During a push the render still sees the entry being
  // left; React renders again if it changed by the commit.)
  const entry = useSyncExternalStore(noSubscription, currentEntry, noEntry);
  const seq = useSyncExternalStore(subscribeSamePageVisits, samePageVisitCount, noVisits);
  const memory = useSyncExternalStore(
    noSubscription,
    () => {
      const list = entry === null || viewer === undefined ? null : listMemory().read<T>(listId(entry, viewer, listKey));
      // A time-dependent read: it only changes when the list crosses its age limit.
      return list && isStaleList(list.loadedAt, Date.now()) ? STALE : list;
    },
    () => null,
  );
  const remembered = memory === STALE ? null : memory;

  const [own, setOwn] = useState<Own<T> | null>(null);
  // A new visit on this entry (`bfcacheId` changed by a replace, or a link to this same page, e.g.
  // Home pressed on Home): the entry's memory, written by the old visit, no longer applies until the
  // reader leaves the entry. So too after a stale list was started over.
  const [freshOn, setFreshOn] = useState<{ visit: string; seq: number; entry: string | null } | null>(null);
  const [seenVisit, setSeenVisit] = useState({ visit: bfcacheId, seq, entry });
  if (seenVisit.visit !== bfcacheId || seenVisit.seq !== seq || seenVisit.entry !== entry) {
    setSeenVisit({ visit: bfcacheId, seq, entry });
    if ((seenVisit.visit !== bfcacheId || seenVisit.seq !== seq) && seenVisit.entry === entry) setFreshOn({ visit: bfcacheId, seq, entry });
  }

  const sameReader = (reader: string | null | undefined) => reader === undefined || viewer === undefined || reader === viewer;
  const ownValid =
    own !== null &&
    own.visit === bfcacheId &&
    own.seq === seq &&
    own.key === listKey &&
    sameReader(own.viewer) &&
    (own.entry === null || entry === null || own.entry === entry);
  const memoryOff = freshOn !== null && freshOn.visit === bfcacheId && freshOn.seq === seq && freshOn.entry === entry;
  const restored: RememberedList<T> | null = ownValid || memoryOff ? null : remembered;
  const value: T = ownValid ? own.value : (restored?.value ?? initial);

  // When the server gave the first page showing: `initial`'s arrival (it changes on a refresh or a
  // new visit), or the remembered list's own time. Kept in effects (it reads the clock).
  const initialSeen = useRef<{ initial: T; at: number } | null>(null);
  // What is showing, for the stable setter, the age check and saving on the way out.
  const latest = useRef({ visit: bfcacheId, seq, key: listKey, viewer, value, pages, entry, loadedAt: 0, ownValid, restored });
  useLayoutEffect(() => {
    if (initialSeen.current?.initial !== initial) initialSeen.current = { initial, at: Date.now() };
    const loadedAt = ownValid && own ? own.loadedAt : restored ? restored.loadedAt : initialSeen.current.at;
    latest.current = { visit: bfcacheId, seq, key: listKey, viewer, value, pages, entry, loadedAt, ownValid, restored };
  });

  // Stable, like useState's setter; it applies to the visit, list and entry showing when it runs.
  // `fresh`: the new value starts with a first page the server just gave (the "New posts" pill,
  // pull to refresh), so the list's age starts again.
  const setValue = useCallback((next: T | ((current: T) => T), { fresh = false }: { fresh?: boolean } = {}) => {
    const shown = latest.current;
    const now = historyEntryKey(true);
    setOwn((current) => {
      const mine =
        current !== null &&
        current.visit === shown.visit &&
        current.seq === shown.seq &&
        current.key === shown.key &&
        current.viewer === shown.viewer &&
        current.entry === now;
      const base = mine ? current.value : shown.value;
      const updated = typeof next === "function" ? (next as (current: T) => T)(base) : next;
      const loadedAt = fresh ? Date.now() : mine ? current.loadedAt : shown.loadedAt;
      return { visit: shown.visit, seq: shown.seq, key: shown.key, viewer: shown.viewer, entry: now, value: updated, loadedAt };
    });
  }, []);

  // Start over at the top: this entry's memory is dropped and the list shows `initial`; with
  // `refresh`, the server is asked for the page again (what Next.js kept is as old as the list).
  const startOver = useCallback(
    (refresh: boolean) => {
      const { visit, seq: visits, key: id, viewer: reader, entry: at } = latest.current;
      setOwn(null);
      setFreshOn({ visit, seq: visits, entry: at });
      if (at !== null && reader !== undefined) listMemory().forget(listId(at, reader, id));
      window.scrollTo({ top: 0, behavior: "instant" });
      if (refresh) router.refresh();
    },
    [router],
  );

  // A stale memory found on arrival (back after a long time, the page re-rendered from what Next.js
  // kept): start over and fetch the page again, once.
  // (Nothing of it is showing: only the memory goes, the page comes again and the reader is put at the top.)
  useLayoutEffect(() => {
    if (memory !== STALE || ownValid || entry === null || viewer === undefined) return;
    listMemory().forget(listId(entry, viewer, listKey));
    window.scrollTo({ top: 0, behavior: "instant" });
    router.refresh();
  }, [memory, ownValid, entry, viewer, listKey, router]);

  // A link to this same page: Next.js keeps the scroll it had; a new visit begins at the top.
  const seenSeq = useRef(seq);
  useLayoutEffect(() => {
    if (seenSeq.current === seq) return;
    seenSeq.current = seq;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [seq]);

  // A page Next.js kept alive, shown again. On another entry with nothing remembered there (a link
  // to it), Next.js leaves the scroll where it was when the page is still in view: go to the top.
  // On the same entry (back / forward) with the list still its own, put the reader back on the card
  // saved when the page was hidden: without the Navigation API (Safari before 26.2) the browser's
  // own scroll restore lands before pictures settle, hundreds of pixels off on snaps.
  const shownEntry = useRef<string | null>(null);
  useLayoutEffect(() => {
    const now = historyEntryKey(true);
    const before = shownEntry.current;
    if (before === null || now === null) return;
    // Shown again after the list grew too old: start over with the server's page.
    if (latest.current.ownValid || !latest.current.restored) {
      if (isStaleList(latest.current.loadedAt, Date.now())) {
        startOver(true);
        return;
      }
    }
    if (restored) return;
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
      if (latest.current.loadedAt === 0) return;
      if (who === undefined) return;
      const where = scroll.y === y ? scroll : { y, anchor: null };
      listMemory().write(listId(at, who, listKey), shown, count(shown), where, latest.current.loadedAt);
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

  // `restored`: what shows is the entry's memory (going back), so it appears as it was: nothing
  // arrives (`useArrivals`).
  return [value, setValue, { restored: restored !== null }] as const;
}

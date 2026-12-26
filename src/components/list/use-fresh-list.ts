"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "@/components/ui/toast";
import { freshOrderOf, newerCount, type FreshCount, type FreshKnown, type FreshList } from "@/domain/feed/fresh";
import { prefersReducedMotion } from "@/lib/motion";

import { fetchFreshList } from "./fresh-client";
import { registerFreshList } from "./fresh-registry";
import { checkOnReturn, nextCheckIn, type FreshClock } from "./fresh-rules";

export type FreshListOptions<P> = {
  /** The list to check (`freshListOf`), or null for a list without a check. */
  list: FreshList | null;
  /** What the list shows now: every key, its first item, when its first page was read. */
  known: FreshKnown;
  /** Shows a fresh first page in place of every page (usePagedList's `startOverWith`). */
  onFresh: (page: P) => void;
  /** The toast when the fresh page cannot be read. */
  errorMessage: string;
};

/**
 * THE "New posts" mechanism, for every list that has a check (docs/UI_DESIGN.md "Interactions").
 * While the list is on screen it asks the server, at the moments `fresh-rules.ts` allows (a while on
 * the list, reading on, coming back to the tab; never while hidden), for the list's first page as
 * keys and times, and compares it with what it shows (`newerCount`). Nothing in the list changes:
 * when something is newer, `fresh` says how much and the list shows the pill (`FreshPill`). Pressing
 * it (`showFresh`) reads the whole first page, shows it in place of every page and scrolls to the top.
 * The same `showFresh` is what pull to refresh calls (registered as the page's list while mounted).
 * Leaving the page (unmounted, or hidden by the router) stops every timer and cancels a check on its way.
 */
export function useFreshList<P>({ list, known, onFresh, errorMessage }: FreshListOptions<P>) {
  const [fresh, setFresh] = useState<FreshCount | null>(null);
  const [loading, setLoading] = useState(false);
  const listId = list ? JSON.stringify(list) : null;

  // The latest values, read by listeners and timers.
  const latest = useRef({ list, known, onFresh, errorMessage, showing: false });
  useEffect(() => {
    latest.current = { list, known, onFresh, errorMessage, showing: fresh !== null };
  });

  // A new first page (a new list, the pill pressed) hides the pill.
  const [seenFirst, setSeenFirst] = useState({ listId, asOf: known.asOf });
  if (seenFirst.listId !== listId || seenFirst.asOf !== known.asOf) {
    setSeenFirst({ listId, asOf: known.asOf });
    setFresh(null);
  }

  const showFresh = useCallback(async (): Promise<boolean> => {
    const { list: current, onFresh: show, errorMessage: message } = latest.current;
    if (!current) return false;
    setLoading(true);
    const answer = await fetchFreshList<P>(current, true);
    setLoading(false);
    if (!answer?.page) {
      toast.error(message);
      return false;
    }
    show(answer.page);
    setFresh(null);
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "instant" : "smooth" });
    return true;
  }, []);

  useEffect(() => {
    if (listId === null) return;
    const unregister = registerFreshList(showFresh);
    const clock: FreshClock = {
      shownAt: Date.now(),
      lastCheckAt: null,
      scrolled: false,
      visible: document.visibilityState === "visible",
      checking: false,
      showing: false,
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    let request: AbortController | null = null;

    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      clock.showing = latest.current.showing;
      const wait = nextCheckIn(clock, Date.now());
      if (wait !== null) timer = setTimeout(check, wait);
    };

    async function check() {
      timer = null;
      const { list: current } = latest.current;
      if (!current) return;
      clock.checking = true;
      request = new AbortController();
      const answer = await fetchFreshList(current, false, request.signal);
      request = null;
      clock.checking = false;
      clock.lastCheckAt = Date.now();
      clock.scrolled = false;
      if (answer) {
        const count = newerCount(freshOrderOf(current), latest.current.known, answer.items);
        if (count.count > 0) {
          clock.showing = true;
          latest.current.showing = true;
          setFresh(count);
        }
      }
      schedule();
    }

    const onReturn = () => {
      clock.visible = document.visibilityState === "visible";
      clock.showing = latest.current.showing;
      if (!clock.visible) {
        // Hidden: no timer runs.
        if (timer !== null) clearTimeout(timer);
        timer = null;
        return;
      }
      if (checkOnReturn(clock, Date.now())) void check();
      else schedule();
    };
    const onScroll = () => {
      if (clock.scrolled) return;
      clock.scrolled = true;
      schedule();
    };

    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("scroll", onScroll, { passive: true });
    schedule();
    return () => {
      unregister();
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("scroll", onScroll);
      if (timer !== null) clearTimeout(timer);
      request?.abort();
    };
  }, [listId, known.asOf, showFresh]);

  return { fresh, loading, showFresh };
}

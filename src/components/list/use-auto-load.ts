"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { isRestoringScroll, onScrollSettled } from "./scroll-anchor";

/** What one Load-more press came to: a page was added, the read failed, or the requester is over a rate limit. */
export type LoadOutcome = "loaded" | "failed" | "rate-limited";

export const AUTO_LOAD = {
  /** How far below the screen the end of the list starts the next page: 1.25 screens. */
  rootMargin: "0px 0px 125% 0px",
  /**
   * Pages read one after another while the end of the list never left that zone (short or empty
   * pages): after this many the button shows instead, so a list that adds nothing cannot loop.
   */
  maxInARow: 3,
} as const;

/** Why auto-loading stopped and the button shows: a failed read, a rate limit, too many pages in a row, no IntersectionObserver. */
export type AutoLoadStop = "failed" | "rate-limited" | "in-a-row" | "unsupported";

const noSubscription = () => () => {};
const observerSupported = () => typeof IntersectionObserver !== "undefined";
const assumeSupported = () => true;

export type AutoLoadOptions = {
  /** Reads the next page; resolves to what came of it (a plain function counts as "loaded"). */
  onLoadMore?: () => Promise<LoadOutcome> | void;
  loading: boolean;
  done: boolean;
  /** False: the list never loads by itself (the button only). */
  enabled?: boolean;
};

/**
 * The end of a Load-more list loading its next page by itself (`LoadMore`): one sentinel watched
 * by an IntersectionObserver `AUTO_LOAD.rootMargin` below the screen.
 *
 * - One read at a time; none while the tab is hidden or a restored list is still being put back in
 *   place (`isRestoringScroll`): going back never starts a burst before the reader is where they were.
 * - A failed read or a rate limit stops it until the reader presses the button (no automatic
 *   retry); so does a run of `AUTO_LOAD.maxInARow` pages that never moved the end out of reach,
 *   until the reader scrolls away from the end and back.
 * - Without IntersectionObserver the button is all there is.
 *
 * `stopped` says why the button shows; `press` is the button's handler (it clears the stop).
 */
export function useAutoLoad({ onLoadMore, loading, done, enabled = true }: AutoLoadOptions) {
  const [stoppedBy, setStopped] = useState<Exclude<AutoLoadStop, "unsupported"> | null>(null);
  const supported = useSyncExternalStore(noSubscription, observerSupported, assumeSupported);
  const stopped: AutoLoadStop | null = supported ? stoppedBy : "unsupported";
  const [element, setElement] = useState<HTMLElement | null>(null);
  const inFlight = useRef(false);
  const inARow = useRef(0);
  const latest = useRef({ onLoadMore, loading, done, stopped, enabled });
  useEffect(() => {
    latest.current = { onLoadMore, loading, done, stopped, enabled };
  });

  const run = useCallback(async (automatic: boolean) => {
    const { onLoadMore: load } = latest.current;
    if (!load || inFlight.current) return;
    inFlight.current = true;
    if (automatic) inARow.current += 1;
    try {
      const outcome = (await load()) ?? "loaded";
      if (outcome === "failed" || outcome === "rate-limited") setStopped(outcome);
    } finally {
      inFlight.current = false;
    }
  }, []);

  /** Is the end of the list within reach now (measured, not the observer's last word)? */
  const near = useCallback(() => {
    if (!element) return false;
    return element.getBoundingClientRect().top < window.innerHeight * 2.25;
  }, [element]);

  const tryAuto = useCallback(() => {
    const now = latest.current;
    if (!now.enabled || now.done || now.loading || now.stopped !== null || inFlight.current) return;
    if (document.visibilityState === "hidden" || isRestoringScroll()) return;
    if (!near()) return;
    if (inARow.current >= AUTO_LOAD.maxInARow) {
      setStopped("in-a-row");
      return;
    }
    void run(true);
  }, [near, run]);

  // Watch the end of the list.
  useEffect(() => {
    if (!enabled || !element || !supported) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) tryAuto();
        else {
          // Away from the end: a new run may begin, and a run that hit the limit may go on.
          inARow.current = 0;
          setStopped((current) => (current === "in-a-row" ? null : current));
        }
      },
      { rootMargin: AUTO_LOAD.rootMargin },
    );
    observer.observe(element);
    const onVisible = () => {
      if (document.visibilityState === "visible") tryAuto();
    };
    document.addEventListener("visibilitychange", onVisible);
    const offSettled = onScrollSettled(tryAuto);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      offSettled();
    };
  }, [enabled, element, supported, tryAuto]);

  // A page arrived and the end is still within reach (a short page): go on, within the run's limit.
  useEffect(() => {
    if (!loading) tryAuto();
  }, [loading, done, tryAuto]);

  const press = useCallback(() => {
    inARow.current = 0;
    setStopped(null);
    void run(false);
  }, [run]);

  return { sentinel: setElement, auto: enabled && stopped === null, stopped, press };
}

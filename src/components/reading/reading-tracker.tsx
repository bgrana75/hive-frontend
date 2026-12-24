"use client";

import { useEffect, useRef, type RefObject } from "react";

import { createDwellClock } from "./reading-queue";
import { readingQueue, useReadingAccount } from "./reading-client";

/** While reading, a dwell report is queued this often (and always when the tab is hidden or the page left). */
const DWELL_REPORT_EVERY_MS = 30_000;

type DwellClock = ReturnType<typeof createDwellClock>;

/**
 * Reports the time spent on one post as `dwell` events (`createDwellClock`: it runs while the tab is
 * visible, the window focused when `followFocus`, and the caller says it is on screen through the
 * returned clock's `onScreen`), every DWELL_REPORT_EVERY_MS, when the tab is hidden or the page left,
 * and when the post changes or unmounts. With `open`, an `open` event first. Only for a logged-in
 * reader: logged out the clock stays null and nothing is sent. The ONE dwell reporter: the post page
 * (ReadingTracker) and a short's watch time (ShortSlide, where the player's own controls take the
 * focus, so focus does not count).
 */
export function useDwellClock(author: string, permlink: string, { open, followFocus }: { open: boolean; followFocus: boolean }): RefObject<DwellClock | null> {
  const clockRef = useRef<DwellClock | null>(null);
  const account = useReadingAccount();

  useEffect(() => {
    if (!account) return;
    const queue = readingQueue();
    if (open) queue.push({ kind: "open", author, permlink });
    const clock = createDwellClock();
    clockRef.current = clock;
    const report = () => {
      const ms = clock.take();
      if (ms > 0) queue.push({ kind: "dwell", author, permlink, ms });
    };
    // The last reading time goes out with the page-hide beacon: report, then flush.
    const reportNow = () => {
      report();
      queue.flush(true);
    };
    const onVisibility = () => {
      clock.set("visible", document.visibilityState === "visible");
      if (document.visibilityState === "hidden") reportNow();
    };
    const onFocus = () => clock.set("focused", true);
    const onBlur = () => clock.set("focused", false);
    clock.set("visible", document.visibilityState === "visible");
    clock.set("focused", followFocus ? document.hasFocus() : true);
    document.addEventListener("visibilitychange", onVisibility);
    if (followFocus) {
      window.addEventListener("focus", onFocus);
      window.addEventListener("blur", onBlur);
    }
    window.addEventListener("pagehide", reportNow);
    const interval = setInterval(report, DWELL_REPORT_EVERY_MS);
    return () => {
      report();
      clockRef.current = null;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", reportNow);
    };
  }, [account, author, permlink, open, followFocus]);

  return clockRef;
}

/**
 * Put inside a post's page article: reports that the post was opened (once per mount) and the
 * focused reading time on it (`useDwellClock`: tab visible, window focused, the article on
 * screen; capped). Only for a logged-in reader. Renders an empty `display: contents` element.
 */
export function ReadingTracker({ author, permlink }: { author: string; permlink: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const clock = useDwellClock(author, permlink, { open: true, followFocus: true });

  useEffect(() => {
    const article = ref.current?.parentElement;
    const current = clock.current;
    if (!article || !current) return;
    if (typeof IntersectionObserver === "undefined") {
      current.set("onScreen", true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => current.set("onScreen", entry.isIntersecting));
    observer.observe(article);
    return () => observer.disconnect();
  });

  return <span ref={ref} className="contents" aria-hidden data-slot="reading-tracker" />;
}

/**
 * Put inside a short's slide while its player is mounted: reports its watch time as dwell (the time
 * `playing` is true while the tab is visible; window focus does not count, the player's own controls
 * take it). Watching any of it marks the short seen (`seenStats`: opened), so the Shorts ranking
 * leaves it out next time and For you's profile learns from it. Only for a logged-in reader.
 */
export function WatchTracker({ author, permlink, playing }: { author: string; permlink: string; playing: boolean }) {
  const clock = useDwellClock(author, permlink, { open: false, followFocus: false });
  useEffect(() => {
    clock.current?.set("onScreen", playing);
  });
  return null;
}

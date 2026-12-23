"use client";

import { useEffect, useRef } from "react";

import { createDwellClock } from "./reading-queue";
import { readingQueue, useReadingAccount } from "./reading-client";

/** While reading, a dwell report is queued this often (and always when the tab is hidden or the page left). */
const DWELL_REPORT_EVERY_MS = 30_000;

/**
 * Put inside a post's page article: reports that the post was opened (once per mount) and the
 * focused reading time on it (`createDwellClock`: tab visible, window focused, the article on
 * screen; capped). Only for a logged-in reader. Renders an empty `display: contents` element.
 */
export function ReadingTracker({ author, permlink }: { author: string; permlink: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const account = useReadingAccount();

  useEffect(() => {
    const article = ref.current?.parentElement;
    if (!account || !article) return;
    const queue = readingQueue();
    queue.push({ kind: "open", author, permlink });
    const clock = createDwellClock();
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
    clock.set("focused", document.hasFocus());
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => clock.set("onScreen", entry.isIntersecting));
    if (observer) observer.observe(article);
    else clock.set("onScreen", true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", reportNow);
    const interval = setInterval(report, DWELL_REPORT_EVERY_MS);
    return () => {
      report();
      clearInterval(interval);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", reportNow);
    };
  }, [account, author, permlink]);

  return <span ref={ref} className="contents" aria-hidden data-slot="reading-tracker" />;
}

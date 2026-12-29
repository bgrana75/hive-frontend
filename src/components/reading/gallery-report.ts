"use client";

import { useCallback, useEffect, useRef } from "react";

import { readingQueue, useReadingAccount } from "./reading-client";

/**
 * Reports how far a logged-in reader browsed a feed card's pictures (the `gallery` reading event,
 * src/domain/reading/reading.ts), at most once per card per browsing: the furthest picture is kept
 * while the reader moves through them and sent when the browsing ends (the card leaves the screen,
 * the page is hidden or left, the card unmounts); later browsing reports again only when it goes
 * further. Opening the first picture alone (picture 1) is never reported. Logged out it reports
 * nothing; the queue drops everything while personalisation is off. Returns `reached(picture)`
 * (1-based) for the gallery to call, and a ref for the element whose leaving the screen ends it.
 */
export function useGalleryReport(author: string, permlink: string) {
  const account = useReadingAccount();
  const furthest = useRef(1);
  const sent = useRef(1);
  const element = useRef<HTMLDivElement>(null);

  const report = useCallback(
    (beacon = false) => {
      if (!account || furthest.current <= sent.current) return;
      sent.current = furthest.current;
      const queue = readingQueue();
      queue.push({ kind: "gallery", author, permlink, picture: furthest.current });
      if (beacon) queue.flush(true);
    },
    [account, author, permlink],
  );

  useEffect(() => {
    const node = element.current;
    if (!account) return;
    const hidden = () => {
      if (document.visibilityState === "hidden") report(true);
    };
    const leaving = () => report(true);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leaving);
    const observer =
      node && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) report();
          })
        : null;
    if (node) observer?.observe(node);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leaving);
      observer?.disconnect();
      report();
    };
  }, [account, report]);

  const reached = useCallback((picture: number) => {
    if (picture > furthest.current) furthest.current = picture;
  }, []);

  return { reached, element };
}

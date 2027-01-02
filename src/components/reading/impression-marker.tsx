"use client";

import { useEffect, useRef } from "react";

import { historyEntryKey, listMemory } from "@/components/list/history-entry";
import { IMPRESSION } from "@/domain/reading/reading";

import { useFeedSource } from "./feed-source";
import { noteJustShown, readingQueue, useReadingAccount } from "./reading-client";

/**
 * Put inside a post card: reports one impression when the card (its parent element) has been at
 * least IMPRESSION.minVisibleShare on screen for IMPRESSION.minVisibleMs, once per history entry:
 * a list shown again (back to the page, kept alive by the router or brought back from the list
 * memory after a reload) does not count its cards a second time; a new visit counts them anew.
 * Only for a logged-in reader; logged out it observes nothing. It renders an empty `display: contents`
 * element, so it has no box and no layout cost. `id`: the post's mirror id, when it has one, added
 * to the browser's just-shown note (`noteJustShown`) so a quick reload of For you leaves it out. The
 * impression names the list the card is in (`useFeedSource`, the nearest FeedSourceProvider).
 */
export function ImpressionMarker({ author, permlink, id }: { author: string; permlink: string; id?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const account = useReadingAccount();
  const source = useFeedSource();

  useEffect(() => {
    const card = ref.current?.parentElement;
    if (!account || !card || typeof IntersectionObserver === "undefined") return;
    const page = historyEntryKey(true);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const visible = entry.isIntersecting && entry.intersectionRatio >= IMPRESSION.minVisibleShare;
        if (visible && timer === null) {
          timer = setTimeout(() => {
            observer.disconnect();
            if (page !== null && !listMemory().firstSighting(page, account, `${author}/${permlink}`)) return;
            readingQueue().push({ kind: "impression", author, permlink, source });
            if (id !== undefined) noteJustShown(id);
          }, IMPRESSION.minVisibleMs);
        } else if (!visible && timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: IMPRESSION.minVisibleShare },
    );
    observer.observe(card);
    return () => {
      observer.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, [account, author, permlink, id, source]);

  return <span ref={ref} className="contents" aria-hidden data-slot="impression-marker" />;
}

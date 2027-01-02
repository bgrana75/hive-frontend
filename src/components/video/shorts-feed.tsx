"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { uniqueItems } from "@/components/list/unique-items";
import { FeedSourceProvider } from "@/components/reading/feed-source";
import { usePagedList } from "@/components/list/use-paged-list";
import { EmptyState } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { VideosIcon } from "@/components/ui/icons";
import { loadMoreShorts } from "@/domain/video/short.actions";
import type { ShortsPage, ShortVideo } from "@/domain/video/short";

import { WHEEL_STEP, WHEEL_STEP_START, wheelStep, type WheelStepState } from "./wheel-step";
import { ShortSlide } from "./short-slide";

/** A slide counts as the one on screen once this share of it is visible. */
const ACTIVE_SHARE = 0.6;
/** Players mounted ahead of the one on screen (each is a 3Speak frame): the next one only. */
const MOUNTED_AHEAD = 1;
/** Load the next page when the reader is this many shorts from the end. */
const LOAD_AHEAD = 3;
/** Slides whose stills load at once. */
const EAGER_STILLS = 2;

const noSubscription = () => () => undefined;

/** Keys that move one short (`KeyboardEvent.key`, lower case); the page's own scrolling would skip or land between shorts. */
const NEXT_KEYS: ReadonlySet<string> = new Set(["arrowdown", "pagedown", "j"]);
const PREVIOUS_KEYS: ReadonlySet<string> = new Set(["arrowup", "pageup", "k"]);

export type ShortsFeedProps = {
  initialPage: ShortsPage;
  /** Ranked for the logged-in reader: remembered for their account only. */
  personal: boolean;
};

/**
 * The Shorts view (docs/UI_DESIGN.md "Videos"): one short per screen, a vertical scroll that snaps
 * to each (the page's own scroll, `html:has([data-slot=shorts-feed])` in globals.css, so the
 * remembered-list layer brings the reader back to the same short), the next page loaded as the
 * reader nears the end. Only the short on screen plays (FeedFramePlayer); the next one's player is
 * mounted ahead, paused; every other short shows its still, so at most two 3Speak frames exist. The
 * sound switch is one for the whole feed (starts muted: browsers only autoplay muted). Keyboard:
 * arrows, Page Up / Page Down or J / K move one short, M switches the sound (not while typing); a
 * wheel notch or a trackpad swipe moves one short too.
 */
export function ShortsFeed({ initialPage, personal }: ShortsFeedProps) {
  const t = useTranslations("Videos.shorts");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: "shorts",
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: loadMoreShorts,
    errorMessage: t("loadMoreError"),
    personal,
  });
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  // Players mount only in the browser, after hydration: the server's HTML holds stills, so nothing
  // from 3Speak loads before the page runs, and hydration never replaces a loading frame.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const list = useRef<HTMLDivElement>(null);

  const items: { short: ShortVideo; reference: string }[] = uniqueItems(pages, (page) => page.shorts, (short) => String(short.id)).map(
    ({ item, page }) => ({ short: item, reference: page.asOf }),
  );
  const count = items.length;

  // Which slide is on screen: the one at least ACTIVE_SHARE visible.
  useEffect(() => {
    const root = list.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= ACTIVE_SHARE) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { threshold: [ACTIVE_SHARE] },
    );
    for (const slide of root.querySelectorAll<HTMLElement>("[data-index]")) observer.observe(slide);
    return () => observer.disconnect();
  }, [count]);

  // The next page, before the reader gets to the end.
  useEffect(() => {
    if (!done && !loading && active >= count - LOAD_AHEAD) loadMore();
    // loadMore is a new function each render; the condition is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, count, done, loading]);

  const goTo = useCallback((index: number) => {
    const slide = list.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    slide?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const key = event.key.toLowerCase();
      if (NEXT_KEYS.has(key) && active < count - 1) goTo(active + 1);
      else if (PREVIOUS_KEYS.has(key) && active > 0) goTo(active - 1);
      else if (key === "m") setMuted((value) => !value);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, count, goTo]);

  // Wheel and trackpad: one short per gesture (wheelStep). Over the player the frame gets the events
  // and the page's snapping does the same job.
  const wheel = useRef<WheelStepState>(WHEEL_STEP_START);
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("textarea, select, [role=dialog], [role=listbox], [role=menu]")) return;
      event.preventDefault();
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * WHEEL_STEP.linePx : Math.sign(event.deltaY) * WHEEL_STEP.thresholdPx;
      const next = wheelStep(wheel.current, delta, event.timeStamp);
      wheel.current = next.state;
      const index = active + next.step;
      if (next.step !== 0 && index >= 0 && index < count) goTo(index);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [active, count, goTo]);

  return (
    <FeedSourceProvider source="shorts">
      <div ref={list} role="feed" aria-label={t("label")} aria-busy={loading} data-slot="shorts-feed" className="flex flex-col">
        <p className="sr-only">{t("keys")}</p>
        {items.map(({ short, reference }, index) => (
          <div key={short.id} data-index={index} className="hc-short-snap">
            <ShortSlide
              short={short}
              reference={reference}
              active={index === active}
              mounted={hydrated && index >= active && index <= active + MOUNTED_AHEAD}
              muted={muted}
              onToggleSound={() => setMuted((value) => !value)}
              onPrevious={index > 0 ? () => goTo(index - 1) : null}
              onNext={index < count - 1 ? () => goTo(index + 1) : null}
              eager={index < EAGER_STILLS}
            />
          </div>
        ))}
        <div className="hc-short-snap flex min-h-40 items-center justify-center px-3 py-8">
          {loading ? <Spinner /> : done ? <EmptyState icon={VideosIcon} title={t("end")} /> : null}
        </div>
      </div>
    </FeedSourceProvider>
  );
}

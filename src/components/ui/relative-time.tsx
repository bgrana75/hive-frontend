"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import { relativeTime } from "@/lib/relative-time";

/**
 * "5m ago" for a timestamp, kept current while the page is open.
 *
 * Hydration and caching (Next.js "Date.now() in a Client Component" guide): the server renders the
 * label against `reference`, a time that travels with the data (a feed page's `asOf`, read inside
 * its cached function), so the HTML is deterministic and the cache entry stays valid. React
 * hydrates with that same reference (the store's server snapshot), then switches to the browser's
 * clock and re-renders once a minute. One shared clock serves every label on the page.
 */
const TICK_MS = 60_000;

let now: number | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  now = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === null) timer = setInterval(tick, TICK_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
      now = null;
    }
  };
}

const getSnapshot = () => (now ??= Date.now());
const getServerSnapshot = () => null;

export type RelativeTimeProps = {
  /** ISO 8601 time of the event. */
  date: string;
  /** ISO 8601 "now" used on the server and while hydrating, so both render the same label. */
  reference: string;
};

export function RelativeTime({ date, reference }: RelativeTimeProps) {
  const t = useTranslations("Time");
  const clock = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { unit, value } = relativeTime(new Date(date), new Date(clock ?? reference));
  return <time dateTime={date}>{t(unit, { count: value })}</time>;
}

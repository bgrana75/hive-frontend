"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { arrivalDelay, KEYFRAMES, MOTION, play } from "@/lib/motion";

/** The attribute that marks a list item for `useArrivals` (its value: the item's key). */
const ARRIVAL_ATTRIBUTE = "data-arrival";

const noSubscription = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

/** The items that arrive in a render: those not seen before, unless the list shows what it remembered. */
export function arrivingKeys(seen: ReadonlySet<string>, keys: readonly string[], restored: boolean): string[] {
  if (restored) return [];
  return keys.filter((key) => !seen.has(key));
}

/**
 * Cards arrive softly (docs/UI_DESIGN.md "Interactions"): the items new to a list fade in and rise
 * a few pixels, staggered briefly (`arrivalDelay`, the whole stagger under 200 ms). Items arrive
 * when the list mounts in the browser (a new tab or sort: its first page), when Load more appends a
 * page, and when the list takes a fresh first page (the "New posts" pill, pull to refresh). Nothing
 * arrives:
 * - in the server's HTML at the first load (the first page hydrating): it is already on screen at
 *   the first paint, and fading it in would hide it again after the script loads (a flash) and hold
 *   back the largest paint;
 * - in a list shown from memory (`restored`: going back), which appears as it was, at once;
 * - on a kept page shown again (React Activity): nothing is new, and a played batch never plays again.
 * Mark each item's outer element with `data-arrival` = its key, inside `container`.
 */
export function useArrivals(container: RefObject<HTMLElement | null>, keys: readonly string[], restored: boolean) {
  // False while hydrating (the server's HTML), true for a list first rendered in the browser.
  const browserMount = useSyncExternalStore(noSubscription, inBrowser, onServer);
  const [track, setTrack] = useState(() => ({ seen: new Set(keys) as ReadonlySet<string>, batch: browserMount && !restored ? keys : [], id: 1 }));
  const unseen = keys.some((key) => !track.seen.has(key));
  if (unseen) {
    setTrack({ seen: new Set([...track.seen, ...keys]), batch: arrivingKeys(track.seen, keys, restored), id: track.id + 1 });
  }

  const played = useRef(0);
  useLayoutEffect(() => {
    if (played.current === track.id) return;
    played.current = track.id;
    if (track.batch.length === 0) return;
    const batch = new Set(track.batch);
    let index = 0;
    for (const item of container.current?.querySelectorAll<HTMLElement>(`[${ARRIVAL_ATTRIBUTE}]`) ?? []) {
      if (!batch.has(item.getAttribute(ARRIVAL_ATTRIBUTE) ?? "")) continue;
      play(item, KEYFRAMES.arrive, { ...MOTION.arrive, delay: arrivalDelay(index) });
      index += 1;
    }
  }, [track, container]);
}

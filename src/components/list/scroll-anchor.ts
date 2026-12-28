import type { ListScroll } from "@/lib/list-memory";

/**
 * Where the reader is in a page's list, and putting them back there (browser only). The anchor is
 * the card the reader opened (else the one at the top of the screen): the n-th outermost `article`
 * or `li` of the visible `<main>`, and how far it is from the top of the window. A restored list renders the same items in the same
 * order, so the n-th item is the same card, wherever pictures above it end up.
 */

const ITEMS = "article, li";

function items(): HTMLElement[] {
  const main = [...document.querySelectorAll<HTMLElement>("main")].find((element) => element.checkVisibility?.() ?? true);
  if (!main) return [];
  return [...main.querySelectorAll<HTMLElement>(ITEMS)].filter((element) => {
    const outer = element.parentElement?.closest(ITEMS);
    return !outer || !main.contains(outer);
  });
}

/**
 * The window's scroll position and the item to come back to: `pressed` (the element the reader just
 * pressed, usually the card they are opening) when it is inside an item on screen, else the item at
 * the top of the screen. Anchoring on the opened card keeps it in place even when the cards around
 * it come back at other heights (pictures, embeds).
 */
export function readListScroll(pressed?: EventTarget | null): ListScroll {
  const all = items();
  const opened = pressed instanceof Element ? all.findIndex((item) => item.contains(pressed)) : -1;
  const onScreen = opened >= 0 && all[opened].getBoundingClientRect().bottom > 0 && all[opened].getBoundingClientRect().top < window.innerHeight;
  const index = onScreen ? opened : all.findIndex((element) => element.getBoundingClientRect().bottom > 0);
  return { y: window.scrollY, anchor: index < 0 ? null : { index, offset: all[index].getBoundingClientRect().top } };
}

const STOP_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

// Restores still holding a position: nothing that depends on where the reader is (auto-loading
// the next page) should act on the scroll position until they end.
let holds = 0;
const settledListeners = new Set<() => void>();

/** Is a restored list still being put back in place? */
export function isRestoringScroll(): boolean {
  return holds > 0;
}

/** Calls `listener` each time the last restore hold ends; returns the unsubscribe. */
export function onScrollSettled(listener: () => void): () => void {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
}

/** How long the position is held while the page settles (pictures, streamed parts). */
const SETTLE_MS = 3000;

/**
 * Scrolls back to `scroll` (to its item when it is there, else to the position) and keeps it there
 * while the page's height changes, until the reader scrolls or touches anything, or SETTLE_MS pass.
 * Returns a function that stops holding.
 */
export function restoreListScroll(scroll: ListScroll): () => void {
  const apply = () => {
    const item = scroll.anchor ? items()[scroll.anchor.index] : undefined;
    const top = item && scroll.anchor ? window.scrollY + item.getBoundingClientRect().top - scroll.anchor.offset : scroll.y;
    if (Math.abs(top - window.scrollY) >= 1) window.scrollTo({ top, behavior: "instant" });
  };
  apply();
  if (typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver(apply);
  observer.observe(document.body);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let held = true;
  holds += 1;
  const stop = () => {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    for (const name of STOP_EVENTS) window.removeEventListener(name, stop);
    if (!held) return;
    held = false;
    holds -= 1;
    if (holds === 0) for (const listener of [...settledListeners]) listener();
  };
  timer = setTimeout(stop, SETTLE_MS);
  for (const name of STOP_EVENTS) window.addEventListener(name, stop, { passive: true });
  return stop;
}

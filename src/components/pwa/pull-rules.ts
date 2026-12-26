/**
 * Pull to refresh in the installed app (docs/PWA.md "Pull to refresh"): pure rules over a touch's
 * travel, tested apart from the listeners. Only from the very top of the page, only a pull that is
 * clearly downward (a sideways swipe on a tab row, or any scroll, is never taken), with resistance,
 * and released past the trigger it reloads the list's first page (the "New posts" path).
 */
export const PULL = {
  /** A touch must travel this far before it is read as a pull or a scroll. */
  decidePx: 8,
  /** The indicator moves this much per pixel of finger travel. */
  resistance: 0.5,
  /** Released at or past this offset (indicator px), it refreshes. */
  triggerPx: 56,
  /** The indicator never goes further. */
  maxPx: 96,
} as const;

/** What a touch that started at the page's top is, after travelling (dx, dy): still undecided, a pull, or anything else. */
export function readPull(startScrollY: number, dx: number, dy: number): "wait" | "pull" | "other" {
  if (startScrollY > 0) return "other";
  if (Math.abs(dx) < PULL.decidePx && Math.abs(dy) < PULL.decidePx) return "wait";
  return dy > 0 && dy > Math.abs(dx) * 1.5 ? "pull" : "other";
}

/** The indicator's offset for a finger travel of `dy`. */
export function pullOffset(dy: number): number {
  return Math.min(Math.max(0, dy * PULL.resistance), PULL.maxPx);
}

export const pullRefreshes = (offset: number): boolean => offset >= PULL.triggerPx;

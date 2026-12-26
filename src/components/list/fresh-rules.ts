/**
 * When a list asks the server whether anything is newer (the "New posts" pill, `useFreshList`).
 * Pure, so the throttling and visibility rules are tested apart from the timers:
 *
 * - **A while on the list**: the first check comes `firstAfterMs` after the list was shown.
 * - **Reading on**: after that, at most one check every `everyMs`, and only when the reader has
 *   scrolled since the last one (an open tab nobody reads is not polled).
 * - **Coming back** to the tab (visible again, or the window focused): a check at once, if the list
 *   has been shown at least `minGapMs` and the last check is at least that old.
 * - **Never** while the tab is hidden (no timer runs then), while a check is on its way, or once the
 *   pill shows (the reader decides; nothing changes until they press).
 */
export const FRESH = {
  firstAfterMs: 120_000,
  everyMs: 150_000,
  minGapMs: 60_000,
} as const;

export interface FreshClock {
  /** When the list (as it is now) was shown. */
  shownAt: number;
  /** The last check's time, or null for none yet. */
  lastCheckAt: number | null;
  /** The reader scrolled since the last check (or since the list was shown). */
  scrolled: boolean;
  visible: boolean;
  /** A check is on its way. */
  checking: boolean;
  /** The pill shows already. */
  showing: boolean;
}

const idle = (clock: FreshClock) => !clock.visible || clock.checking || clock.showing;

/** In how many ms the next timed check is due (0: now), or null when only an event (a scroll, coming back) can make one due. */
export function nextCheckIn(clock: FreshClock, now: number): number | null {
  if (idle(clock)) return null;
  const due = clock.lastCheckAt === null ? clock.shownAt + FRESH.firstAfterMs : clock.scrolled ? clock.lastCheckAt + FRESH.everyMs : null;
  return due === null ? null : Math.max(0, due - now);
}

/** Coming back to the tab: check now? */
export function checkOnReturn(clock: FreshClock, now: number): boolean {
  if (idle(clock)) return false;
  if (now - clock.shownAt < FRESH.minGapMs) return false;
  return clock.lastCheckAt === null || now - clock.lastCheckAt >= FRESH.minGapMs;
}

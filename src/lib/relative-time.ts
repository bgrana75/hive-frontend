/** Units of a relative time label, smallest first. */
export type RelativeTimeUnit = "now" | "minute" | "hour" | "day" | "week" | "month" | "year";

export interface RelativeTime {
  unit: RelativeTimeUnit;
  /** Whole units elapsed (floored); 0 for "now". */
  value: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * How long ago `then` was at `now`, in the largest whole unit: under a minute is "now", then
 * minutes, hours, days (under a week), weeks (under 30 days), months, years. A future `then`
 * (clock skew) counts as "now". Pure: the caller chooses the clock, so server and browser agree.
 * The words come from the messages file (`Time` namespace).
 */
export function relativeTime(then: Date, now: Date): RelativeTime {
  const elapsed = now.getTime() - then.getTime();
  if (!Number.isFinite(elapsed) || elapsed < MINUTE) return { unit: "now", value: 0 };
  if (elapsed < HOUR) return { unit: "minute", value: Math.floor(elapsed / MINUTE) };
  if (elapsed < DAY) return { unit: "hour", value: Math.floor(elapsed / HOUR) };
  if (elapsed < WEEK) return { unit: "day", value: Math.floor(elapsed / DAY) };
  if (elapsed < MONTH) return { unit: "week", value: Math.floor(elapsed / WEEK) };
  if (elapsed < YEAR) return { unit: "month", value: Math.floor(elapsed / MONTH) };
  return { unit: "year", value: Math.floor(elapsed / YEAR) };
}

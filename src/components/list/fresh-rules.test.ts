import { describe, expect, it } from "vitest";

import { checkOnReturn, FRESH, nextCheckIn, type FreshClock } from "./fresh-rules";

const clock = (over: Partial<FreshClock> = {}): FreshClock => ({
  shownAt: 0,
  lastCheckAt: null,
  scrolled: false,
  visible: true,
  checking: false,
  showing: false,
  ...over,
});

describe("nextCheckIn", () => {
  it("the first check comes a while after the list was shown", () => {
    expect(nextCheckIn(clock(), 0)).toBe(FRESH.firstAfterMs);
    expect(nextCheckIn(clock(), FRESH.firstAfterMs + 5)).toBe(0);
  });

  it("afterwards, at most one every everyMs, and only when the reader scrolled since", () => {
    expect(nextCheckIn(clock({ lastCheckAt: 1000 }), 2000)).toBeNull();
    expect(nextCheckIn(clock({ lastCheckAt: 1000, scrolled: true }), 2000)).toBe(FRESH.everyMs - 1000);
  });

  it("no timer while hidden, while a check is on its way, or once the pill shows", () => {
    expect(nextCheckIn(clock({ visible: false }), 0)).toBeNull();
    expect(nextCheckIn(clock({ checking: true }), 0)).toBeNull();
    expect(nextCheckIn(clock({ showing: true }), 0)).toBeNull();
  });

  it("checks are between two and three minutes apart", () => {
    expect(FRESH.everyMs).toBeGreaterThanOrEqual(120_000);
    expect(FRESH.everyMs).toBeLessThanOrEqual(180_000);
  });
});

describe("checkOnReturn", () => {
  it("coming back checks at once when the list and the last check are old enough", () => {
    expect(checkOnReturn(clock(), FRESH.minGapMs)).toBe(true);
    expect(checkOnReturn(clock({ lastCheckAt: FRESH.minGapMs }), FRESH.minGapMs * 2)).toBe(true);
  });

  it("not right after the list was shown or checked, and never twice in a burst of events", () => {
    expect(checkOnReturn(clock(), FRESH.minGapMs - 1)).toBe(false);
    expect(checkOnReturn(clock({ lastCheckAt: 100_000 }), 100_000 + FRESH.minGapMs - 1)).toBe(false);
    expect(checkOnReturn(clock({ checking: true }), FRESH.minGapMs * 3)).toBe(false);
    expect(checkOnReturn(clock({ showing: true }), FRESH.minGapMs * 3)).toBe(false);
    expect(checkOnReturn(clock({ visible: false }), FRESH.minGapMs * 3)).toBe(false);
  });
});

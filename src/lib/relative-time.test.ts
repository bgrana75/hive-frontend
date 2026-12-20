import { describe, expect, it } from "vitest";

import { relativeTime } from "./relative-time";

const now = new Date("2026-12-19T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("relativeTime", () => {
  it("says now under a minute, and for future times", () => {
    expect(relativeTime(ago(59_999), now)).toEqual({ unit: "now", value: 0 });
    expect(relativeTime(new Date(now.getTime() + 5 * MINUTE), now)).toEqual({ unit: "now", value: 0 });
    expect(relativeTime(new Date(Number.NaN), now)).toEqual({ unit: "now", value: 0 });
  });

  it("uses the largest whole unit, floored", () => {
    expect(relativeTime(ago(MINUTE), now)).toEqual({ unit: "minute", value: 1 });
    expect(relativeTime(ago(59 * MINUTE + 59_000), now)).toEqual({ unit: "minute", value: 59 });
    expect(relativeTime(ago(HOUR), now)).toEqual({ unit: "hour", value: 1 });
    expect(relativeTime(ago(23 * HOUR + 59 * MINUTE), now)).toEqual({ unit: "hour", value: 23 });
    expect(relativeTime(ago(DAY), now)).toEqual({ unit: "day", value: 1 });
    expect(relativeTime(ago(6 * DAY + 23 * HOUR), now)).toEqual({ unit: "day", value: 6 });
    expect(relativeTime(ago(7 * DAY), now)).toEqual({ unit: "week", value: 1 });
    expect(relativeTime(ago(29 * DAY), now)).toEqual({ unit: "week", value: 4 });
    expect(relativeTime(ago(30 * DAY), now)).toEqual({ unit: "month", value: 1 });
    expect(relativeTime(ago(400 * DAY), now)).toEqual({ unit: "year", value: 1 });
  });
});

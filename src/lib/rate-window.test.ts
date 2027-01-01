import { describe, expect, it } from "vitest";

import { createRateWindow } from "./rate-window";

describe("createRateWindow", () => {
  it("allows a burst of perSecond, then refills at perSecond", () => {
    let t = 0;
    const rate = createRateWindow({ perSecond: 4, now: () => t });
    expect([1, 2, 3, 4, 5].map(() => rate.take())).toEqual([true, true, true, true, false]);
    t = 250;
    expect(rate.take()).toBe(true);
    expect(rate.take()).toBe(false);
    t = 10_000;
    expect(rate.perSecond()).toBe(0.1);
  });

  it("handles budgets under one per second", () => {
    let t = 0;
    const rate = createRateWindow({ perSecond: 0.5, now: () => t });
    expect(rate.take()).toBe(true);
    t = 1_000;
    expect(rate.take()).toBe(false);
    t = 2_000;
    expect(rate.take()).toBe(true);
  });
});

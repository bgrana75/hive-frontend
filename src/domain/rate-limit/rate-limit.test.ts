import { describe, expect, it } from "vitest";

import { RATE_LIMITS, retryAfterSeconds, windowStart } from "./rate-limit";

describe("rate limit windows", () => {
  it("aligns windows to multiples of their length", () => {
    const now = new Date("2026-12-20T10:07:30.000Z");
    expect(windowStart(now, 10 * 60_000).toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(windowStart(now, 60_000).toISOString()).toBe("2026-12-20T10:07:00.000Z");
  });

  it("says how long until the window ends, at least a second", () => {
    expect(retryAfterSeconds(new Date("2026-12-20T10:07:30.000Z"), 60_000)).toBe(30);
    expect(retryAfterSeconds(new Date("2026-12-20T10:07:59.999Z"), 60_000)).toBe(1);
  });

  it("every policy has a positive limit and a window under an hour (the sweep keeps an hour)", () => {
    for (const policy of Object.values(RATE_LIMITS)) {
      expect(policy.limit).toBeGreaterThan(0);
      expect(policy.windowMs).toBeLessThanOrEqual(3_600_000);
    }
  });
});

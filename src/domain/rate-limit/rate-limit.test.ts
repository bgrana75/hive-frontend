import { describe, expect, it } from "vitest";

import { LONGEST_WINDOW_MS, RATE_LIMITS, retryAfterSeconds, windowStart } from "./rate-limit";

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

  it("every policy has a positive limit and a window of at most a day, which the sweep keeps", () => {
    for (const policy of Object.values(RATE_LIMITS)) {
      expect(policy.limit).toBeGreaterThan(0);
      expect(policy.windowMs).toBeLessThanOrEqual(LONGEST_WINDOW_MS);
    }
    expect(LONGEST_WINDOW_MS).toBe(86_400_000);
  });

  it("caps what a stolen session can do per day on the server route", () => {
    // Per account per day: votes, comments, follows and joins together; each also per minute.
    expect(RATE_LIMITS.voteDay.limit).toBeLessThanOrEqual(200);
    expect(RATE_LIMITS.commentDay.limit).toBeLessThanOrEqual(100);
    expect(RATE_LIMITS.socialDay.limit).toBeLessThanOrEqual(300);
    for (const minute of ["voteMinute", "commentMinute", "socialMinute", "deleteCommentMinute"] as const) {
      expect(RATE_LIMITS[minute].windowMs).toBe(60_000);
      expect(RATE_LIMITS[minute].limit).toBeLessThanOrEqual(RATE_LIMITS.serverSignAccount.limit);
    }
  });
});

describe("root post limits", () => {
  it("follow the chain's one root post per 5 minutes, with a daily cap", () => {
    expect(RATE_LIMITS.postFiveMinutes).toEqual({ limit: 1, windowMs: 5 * 60_000 });
    expect(RATE_LIMITS.postDay).toEqual({ limit: 10, windowMs: 86_400_000 });
  });
});

describe("image upload limits", () => {
  it("cap each account (10 per 10 minutes, 50 a day) and everyone together (the hoster's quota is shared)", () => {
    expect(RATE_LIMITS.imageUploadTenMinutes).toEqual({ limit: 10, windowMs: 10 * 60_000 });
    expect(RATE_LIMITS.imageUploadDay).toEqual({ limit: 50, windowMs: 86_400_000 });
    expect(RATE_LIMITS.imageUploadGlobalMinute.limit).toBeLessThan(RATE_LIMITS.imageUploadGlobalDay.limit);
    expect(RATE_LIMITS.imageUploadGlobalDay.limit).toBeLessThanOrEqual(300);
  });
});

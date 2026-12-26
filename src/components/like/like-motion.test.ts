import { describe, expect, it } from "vitest";

import { likeMotion } from "./like-motion";

describe("likeMotion", () => {
  it("a press that likes: burst and the count rolls up", () => {
    expect(likeMotion({ liked: false, count: 4, taps: 0 }, { liked: true, count: 5, taps: 1 })).toEqual({ burst: true, roll: "up" });
  });

  it("a press that unlikes: the count rolls down, no burst", () => {
    expect(likeMotion({ liked: true, count: 5, taps: 1 }, { liked: false, count: 4, taps: 2 })).toEqual({ burst: false, roll: "down" });
  });

  it("the server's state arriving moves nothing (no press)", () => {
    expect(likeMotion({ liked: false, count: 4, taps: 0 }, { liked: true, count: 9, taps: 0 })).toEqual({ burst: false, roll: null });
  });

  it("a rollback after a failed like returns quietly", () => {
    // The press already played; the rollback changes the state without a press.
    expect(likeMotion({ liked: true, count: 5, taps: 1 }, { liked: false, count: 4, taps: 1 })).toEqual({ burst: false, roll: null });
  });

  it("a press whose count does not change (a count not yet known) still bursts", () => {
    expect(likeMotion({ liked: false, count: 0, taps: 3 }, { liked: true, count: 0, taps: 4 })).toEqual({ burst: true, roll: null });
  });
});

import { describe, expect, it } from "vitest";

import { PULL, pullOffset, pullRefreshes, readPull } from "./pull-rules";

describe("pull to refresh", () => {
  it("only from the top, and only a clearly downward pull", () => {
    expect(readPull(0, 0, 3)).toBe("wait");
    expect(readPull(0, 2, 30)).toBe("pull");
    expect(readPull(12, 0, 30)).toBe("other");
    expect(readPull(0, 0, -30)).toBe("other");
    // A sideways swipe on a tab row is not a pull.
    expect(readPull(0, 30, 12)).toBe("other");
  });

  it("moves with resistance, never past its limit, and refreshes past the trigger", () => {
    expect(pullOffset(40)).toBe(40 * PULL.resistance);
    expect(pullOffset(-10)).toBe(0);
    expect(pullOffset(10_000)).toBe(PULL.maxPx);
    expect(pullRefreshes(pullOffset(PULL.triggerPx / PULL.resistance))).toBe(true);
    expect(pullRefreshes(pullOffset(PULL.triggerPx / PULL.resistance - 2))).toBe(false);
  });
});

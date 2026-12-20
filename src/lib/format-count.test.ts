import { describe, expect, it } from "vitest";

import { formatCount } from "./format-count";

describe("formatCount", () => {
  it("shows small counts exactly", () => {
    expect(formatCount(0, "en")).toBe("0");
    expect(formatCount(7, "en")).toBe("7");
    expect(formatCount(999, "en")).toBe("999");
  });

  it("compacts thousands and millions with at most one decimal", () => {
    expect(formatCount(1000, "en")).toBe("1K");
    expect(formatCount(1234, "en")).toBe("1.2K");
    expect(formatCount(12_345, "en")).toBe("12.3K");
    expect(formatCount(3_400_000, "en")).toBe("3.4M");
  });

  it("treats negative, fractional and non-finite input safely", () => {
    expect(formatCount(-5, "en")).toBe("0");
    expect(formatCount(86.9, "en")).toBe("86");
    expect(formatCount(Number.NaN, "en")).toBe("0");
  });

  it("follows the locale", () => {
    expect(formatCount(1234, "de")).toBe("1234");
    expect(formatCount(1_500_000, "de")).toBe("1,5\u00a0Mio.");
  });
});

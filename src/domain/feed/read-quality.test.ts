import { describe, expect, it } from "vitest";

import { READ_QUALITY, readPriors, readQuality } from "./read-quality";

describe("read quality", () => {
  const priors = { openRate: 0.2, completion: 0.5 };

  it("is exactly 1 without data or without site priors", () => {
    expect(readQuality({}, priors)).toBe(1);
    expect(readQuality({ readers: 100, opens: 90, completionSum: 80 }, null)).toBe(1);
    expect(readPriors([{}, { readers: 0 }])).toBeNull();
  });

  it("barely moves on a small sample (smoothed toward the site average)", () => {
    const one = readQuality({ readers: 1, opens: 1, completionSum: 1 }, priors);
    expect(one).toBeGreaterThan(1);
    expect(one).toBeLessThan(1.25);
  });

  it("rewards posts readers open and read through, and demotes ones they skip, within bounds", () => {
    expect(readQuality({ readers: 200, opens: 150, completionSum: 140 }, priors)).toBe(READ_QUALITY.max);
    expect(readQuality({ readers: 200, opens: 2, completionSum: 0.2 }, priors)).toBe(READ_QUALITY.min);
    const opened = readQuality({ readers: 50, opens: 25, completionSum: 5 }, priors);
    const read = readQuality({ readers: 50, opens: 25, completionSum: 20 }, priors);
    expect(read).toBeGreaterThan(opened);
  });

  it("computes the site averages from the candidates", () => {
    expect(readPriors([{ readers: 10, opens: 2, completionSum: 1 }, { readers: 10, opens: 2, completionSum: 1 }])).toEqual({ openRate: 0.2, completion: 0.5 });
  });
});

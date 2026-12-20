import { describe, expect, it } from "vitest";

import { chunks } from "@/lib/chunks";

import { describeResult, emptyQueryStats } from "./ingest";

describe("describeResult", () => {
  it("lists counts, details and HafSQL timings", () => {
    expect(
      describeResult(
        {
          stream: "content",
          read: 200,
          written: 12,
          details: { pages: 1 },
          hafsql: { queries: 2, totalMs: 900, maxMs: 600 },
        },
        1234,
      ),
    ).toBe("read=200 written=12 pages=1 hafsql=2q/900ms(max 600ms) took=1234ms");
  });

  it("says why a stream was skipped and omits HafSQL when unused", () => {
    expect(
      describeResult(
        { stream: "communities", read: 0, written: 0, skipped: "synced recently", hafsql: emptyQueryStats() },
        5,
      ),
    ).toBe("skipped (synced recently) took=5ms");
  });
});

describe("chunks", () => {
  it("splits into slices of at most the size", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 3)).toEqual([]);
    expect(() => chunks([1], 0)).toThrow(RangeError);
  });
});

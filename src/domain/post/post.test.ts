import { describe, expect, it } from "vitest";

import {
  decodeCursor,
  encodeCursor,
  hotScore,
  mobileMediaOf,
  parsePostSort,
  rankedAfter,
  rankHot,
} from "./post";

const asOf = new Date("2026-12-19T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);

describe("hotScore", () => {
  it("is 1 for a brand-new post nobody reacted to", () => {
    expect(hotScore({ likes: 0, humanRepliers: 0, createdAt: asOf }, asOf)).toBe(1);
  });

  it("halves every 36 hours", () => {
    const fresh = hotScore({ likes: 2, humanRepliers: 1, createdAt: asOf }, asOf);
    const older = hotScore({ likes: 2, humanRepliers: 1, createdAt: hoursAgo(36) }, asOf);
    expect(older).toBeCloseTo(fresh / 2, 10);
  });

  it("grows with likes and human repliers, log-scaled", () => {
    const score = (likes: number, humanRepliers: number) => hotScore({ likes, humanRepliers, createdAt: asOf }, asOf);
    expect(score(1, 0)).toBeGreaterThan(score(0, 0));
    expect(score(0, 1)).toBe(score(1, 0));
    expect(score(10, 0) - score(9, 0)).toBeLessThan(score(1, 0) - score(0, 0));
  });

  it("ignores negative inputs and future dates", () => {
    expect(hotScore({ likes: -5, humanRepliers: -1, createdAt: new Date(asOf.getTime() + 60_000) }, asOf)).toBe(1);
  });

  it("lets a discussed post outrank a newer silent one for a while", () => {
    const discussed = hotScore({ likes: 0, humanRepliers: 6, createdAt: hoursAgo(24) }, asOf);
    const silent = hotScore({ likes: 0, humanRepliers: 0, createdAt: hoursAgo(1) }, asOf);
    expect(discussed).toBeGreaterThan(silent);
  });
});

describe("rankHot and rankedAfter", () => {
  const candidates = [
    { id: 1, likes: 0, humanRepliers: 0, createdAt: hoursAgo(2) },
    { id: 2, likes: 0, humanRepliers: 5, createdAt: hoursAgo(10) },
    { id: 3, likes: 0, humanRepliers: 0, createdAt: hoursAgo(2) },
    { id: 4, likes: 0, humanRepliers: 0, createdAt: hoursAgo(100) },
  ];

  it("orders by score, newer id first on ties", () => {
    expect(rankHot(candidates, asOf).map(({ id }) => id)).toEqual([2, 3, 1, 4]);
  });

  it("continues after a keyset position", () => {
    const ranked = rankHot(candidates, asOf);
    expect(rankedAfter(ranked, ranked[1]).map(({ id }) => id)).toEqual([1, 4]);
    expect(rankedAfter(ranked, null)).toEqual(ranked);
  });
});

describe("cursors", () => {
  it("round-trip", () => {
    const hot = { sort: "hot", asOf: asOf.toISOString(), score: 1.25, id: 7 } as const;
    expect(decodeCursor("hot", encodeCursor(hot))).toEqual(hot);
    const fresh = { sort: "new", createdAt: asOf.toISOString(), id: 9 } as const;
    expect(decodeCursor("new", encodeCursor(fresh))).toEqual(fresh);
  });

  it("are null when malformed or for another sort", () => {
    expect(decodeCursor("new", "not-base64!")).toBeNull();
    expect(decodeCursor("new", encodeCursor({ sort: "hot", asOf: asOf.toISOString(), score: 1, id: 1 }))).toBeNull();
    expect(decodeCursor("hot", btoa(JSON.stringify({ sort: "hot", asOf: "yesterday", score: 1, id: 1 })))).toBeNull();
    expect(decodeCursor("hot", null)).toBeNull();
  });
});

describe("parsePostSort and mobileMediaOf", () => {
  it("defaults unknown sorts to hot", () => {
    expect(parsePostSort("new")).toBe("new");
    expect(parsePostSort("trending")).toBe("hot");
    expect(parsePostSort(undefined)).toBe("hot");
  });

  it("shows the image, else the excerpt, on phones", () => {
    expect(mobileMediaOf("https://images.hive.blog/p/x", "text")).toBe("image");
    expect(mobileMediaOf(null, "text")).toBe("excerpt");
    expect(mobileMediaOf(null, "")).toBe("none");
  });
});

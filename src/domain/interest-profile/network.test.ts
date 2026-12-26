import { describe, expect, it } from "vitest";

import { buildNetwork, EMPTY_NETWORK, NETWORK, networkStrength, parseStoredNetwork, type NetworkCandidate } from "./network";

/** The reader's network: authors their follows follow, weighed against popularity. */

const none = () => false;

describe("networkStrength", () => {
  it("is the cosine of follows used and the author's followers", () => {
    expect(networkStrength(30, 300, 1_200)).toBeCloseTo(30 / Math.sqrt(300 * 1_200), 12);
  });

  it("holds tiny accounts to the follower floor, and is 0 without overlap or follows", () => {
    expect(networkStrength(5, 100, 10)).toBe(networkStrength(5, 100, NETWORK.followerFloor));
    expect(networkStrength(0, 100, 500)).toBe(0);
    expect(networkStrength(5, 0, 500)).toBe(0);
  });
});

describe("buildNetwork", () => {
  it("ranks a niche author above one everyone follows, even with fewer follows in common", () => {
    const candidates: NetworkCandidate[] = [
      { name: "celebrity", overlap: 80, followers: 30_000 },
      { name: "niche", overlap: 25, followers: 400 },
    ];
    const network = buildNetwork(candidates, 300, none);
    expect(Object.keys(network.authors)).toEqual(["niche", "celebrity"]);
    expect(network.authors.niche).toBe(1);
    expect(network.authors.celebrity).toBeLessThan(0.5);
    expect(network.overlap).toEqual({ niche: 25, celebrity: 80 });
    expect(network.used).toBe(300);
  });

  it("drops excluded names (the reader, follows, mutes) and authors under the overlap floor", () => {
    const candidates: NetworkCandidate[] = [
      { name: "me", overlap: 50, followers: 500 },
      { name: "followed", overlap: 40, followers: 500 },
      { name: "rare", overlap: NETWORK.minOverlap - 1, followers: 100 },
      { name: "kept", overlap: NETWORK.minOverlap, followers: 300 },
    ];
    const network = buildNetwork(candidates, 200, (name) => name === "me" || name === "followed");
    expect(Object.keys(network.authors)).toEqual(["kept"]);
  });

  it("keeps the strongest NETWORK.maxAuthors", () => {
    const candidates = Array.from({ length: NETWORK.maxAuthors + 20 }, (_, index): NetworkCandidate => ({ name: `a${index}`, overlap: 3 + index, followers: 1_000 }));
    const network = buildNetwork(candidates, 300, none);
    expect(Object.keys(network.authors)).toHaveLength(NETWORK.maxAuthors);
    expect(network.authors[`a${NETWORK.maxAuthors + 19}`]).toBe(1);
    expect(network.authors.a0).toBeUndefined();
  });

  it("is empty with nothing left", () => {
    expect(buildNetwork([], 120, none)).toEqual({ ...EMPTY_NETWORK, used: 120 });
  });
});

describe("parseStoredNetwork", () => {
  it("reads back what the stream stores", () => {
    const stored = buildNetwork([{ name: "niche", overlap: 9, followers: 300 }], 100, none);
    expect(parseStoredNetwork(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
  });

  it("reads anything malformed as no network", () => {
    expect(parseStoredNetwork({})).toEqual(EMPTY_NETWORK);
    expect(parseStoredNetwork(null)).toEqual(EMPTY_NETWORK);
    expect(parseStoredNetwork([1])).toEqual(EMPTY_NETWORK);
    expect(parseStoredNetwork({ authors: { a: "x", b: -1, c: 0.5 }, used: "many" })).toEqual({ authors: { c: 0.5 }, overlap: {}, used: 0 });
  });
});

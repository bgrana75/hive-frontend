import { describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor, FEED_CURSOR_MAX_LENGTH, mobileMediaOf, parseFeedTab, parsePostSort } from "./post";

const asOf = new Date("2026-12-19T12:00:00Z");

describe("cursors", () => {
  it("round-trip, cap state included", () => {
    const hot = { sort: "hot" as const, asOf: asOf.toISOString(), score: 1.25, id: 7, deferred: [3, 4], recent: [9, 8] };
    expect(decodeCursor("hot", encodeCursor(hot))).toEqual(hot);
    const fresh = { sort: "new", createdAt: asOf.toISOString(), id: 9 } as const;
    expect(decodeCursor("new", encodeCursor(fresh))).toEqual(fresh);
  });

  it("accept a Hot cursor from before the caps as one with nothing waiting", () => {
    const old = { sort: "hot", asOf: asOf.toISOString(), score: 1, id: 1 } as const;
    expect(decodeCursor("hot", encodeCursor(old))).toEqual({ ...old, deferred: [], recent: [] });
  });

  it("fit a full cap state within the length limit", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => 99_999_999 - i);
    const full = encodeCursor({ sort: "hot", asOf: asOf.toISOString(), score: 1.2345678901234, id: 99_999_999, deferred: ids(60), recent: ids(19) });
    expect(full.length).toBeLessThanOrEqual(FEED_CURSOR_MAX_LENGTH);
    expect(decodeCursor("hot", full)).not.toBeNull();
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
    expect(parsePostSort("following")).toBe("hot");
    expect(parseFeedTab({ kind: "all" }, "following")).toBe("following");
    expect(parseFeedTab({ kind: "all" }, "new")).toBe("new");
    expect(parseFeedTab({ kind: "all" }, ["following"])).toBe("hot");
    // Following is a home tab only.
    expect(parseFeedTab({ kind: "community", name: "hive-1" }, "following")).toBe("hot");
    expect(parseFeedTab({ kind: "topic", tag: "travel" }, "new")).toBe("new");
  });

  it("shows the image, else the excerpt, on phones", () => {
    expect(mobileMediaOf("https://images.hive.blog/p/x", "text")).toBe("image");
    expect(mobileMediaOf(null, "text")).toBe("excerpt");
    expect(mobileMediaOf(null, "")).toBe("none");
  });
});

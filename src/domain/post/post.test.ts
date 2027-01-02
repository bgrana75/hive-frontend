import { describe, expect, it } from "vitest";

import {
  ALL_POSTS,
  feedSourceOf,
  capsCommunities,
  decodeCursor,
  encodeCursor,
  FEED_CURSOR_MAX_LENGTH,
  feedLayoutOf,
  feedTabsOf,
  mobileMediaOf,
  parseFeedTab,
  parsePostSort,
  parseVideoSource,
  postLayoutOf,
  scopeWithQuery,
  VIDEO_POSTS,
} from "./post";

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

describe("the videos scope", () => {
  it("takes its filter from the query, anything unknown being every video", () => {
    expect(scopeWithQuery(VIDEO_POSTS, { source: "3speak" })).toEqual({ kind: "videos", source: "3speak" });
    expect(scopeWithQuery(VIDEO_POSTS, { source: "tiktok" })).toEqual({ kind: "videos", source: "all" });
    expect(scopeWithQuery(VIDEO_POSTS, {})).toEqual({ kind: "videos", source: "all" });
    expect(parseVideoSource(["3speak"])).toBe("all");
    expect(scopeWithQuery(ALL_POSTS, { source: "3speak" })).toBe(ALL_POSTS);
  });

  it("has Hot and New, and no per-community cap", () => {
    expect(feedTabsOf(VIDEO_POSTS)).toEqual(["hot", "new"]);
    expect(capsCommunities(VIDEO_POSTS)).toBe(false);
    expect(capsCommunities(ALL_POSTS)).toBe(true);
  });
});

describe("layouts", () => {
  const video = { provider: "3speak" as const, id: "alice/abcd1234", url: "https://3speak.tv/watch?v=alice/abcd1234", name: "3Speak" };
  const shown = { hidden: false, reasons: [] };

  it("lays the Videos view out as a grid and every other feed as the list", () => {
    expect(feedLayoutOf(VIDEO_POSTS)).toBe("grid");
    expect(feedLayoutOf({ kind: "videos", source: "3speak" })).toBe("grid");
    expect(feedLayoutOf(ALL_POSTS)).toBe("list");
    expect(feedLayoutOf({ kind: "community", name: "hive-123" })).toBe("list");
  });

  it("gives a post that leads with a video the watch page, and every other post the article", () => {
    expect(postLayoutOf({ video, visibility: shown })).toBe("watch");
    expect(postLayoutOf({ video: null, visibility: shown })).toBe("article");
    expect(postLayoutOf({ video, visibility: { hidden: true, reasons: ["nsfw"] } })).toBe("article");
  });
});

describe("feedSourceOf", () => {
  it("names home's tab, or the place a feed is scoped to", () => {
    expect(feedSourceOf("hot", ALL_POSTS)).toBe("hot");
    expect(feedSourceOf("for-you", ALL_POSTS)).toBe("for-you");
    expect(feedSourceOf("new", { kind: "community", name: "hive-1" })).toBe("community");
    expect(feedSourceOf("hot", { kind: "topic", tag: "photo" })).toBe("topic");
    expect(feedSourceOf("new", { kind: "author", name: "alice" })).toBe("profile");
    expect(feedSourceOf("hot", VIDEO_POSTS)).toBe("videos");
  });
});

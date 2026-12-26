import { describe, expect, it } from "vitest";

import type { PostSummary } from "@/domain/post/post";
import type { SnapSummary } from "@/domain/snap/snap";

import { freshListOf, freshListSchema, freshOrderOf, isPersonalFreshList, newerCount, postFreshItems, snapFreshItems, type FreshItem } from "./fresh";

const item = (key: string, at: string): FreshItem => ({ key, at });
const known = (keys: string[], asOf = "2026-12-26T10:00:00.000Z") => ({ keys: new Set(keys), first: keys[0] ?? null, asOf });

describe("freshListOf", () => {
  it("home, a community and a topic in Hot or New; Following; For you", () => {
    expect(freshListOf("hot", { kind: "all" })).toEqual({ kind: "posts", sort: "hot", scope: { kind: "all" } });
    expect(freshListOf("new", { kind: "community", name: "hive-123" })).toEqual({ kind: "posts", sort: "new", scope: { kind: "community", name: "hive-123" } });
    expect(freshListOf("new", { kind: "topic", tag: "photo" })?.kind).toBe("posts");
    expect(freshListOf("following", { kind: "all" })).toEqual({ kind: "following" });
    expect(freshListOf("for-you", { kind: "all" })).toEqual({ kind: "for-you" });
  });

  it("no check for an author's posts, Videos, or a list with its own source", () => {
    expect(freshListOf("new", { kind: "author", name: "alice" })).toBeNull();
    expect(freshListOf("hot", { kind: "videos", source: "all" })).toBeNull();
    expect(freshListOf("new-users", { kind: "all" })).toBeNull();
  });
});

describe("the request's list", () => {
  it("takes names and tags only in their stored form", () => {
    expect(freshListSchema.safeParse({ kind: "posts", sort: "hot", scope: { kind: "community", name: "hive-123" } }).success).toBe(true);
    expect(freshListSchema.safeParse({ kind: "posts", sort: "hot", scope: { kind: "community", name: "Hive-123" } }).success).toBe(false);
    expect(freshListSchema.safeParse({ kind: "posts", sort: "hot", scope: { kind: "author", name: "alice" } }).success).toBe(false);
    expect(freshListSchema.safeParse({ kind: "snaps", hideAutomated: true, app: "peakd" }).success).toBe(true);
    expect(freshListSchema.safeParse({ kind: "new-users", window: "2y" }).success).toBe(false);
  });

  it("Following and For you are per user; Hot and For you are ranked", () => {
    expect(isPersonalFreshList({ kind: "following" })).toBe(true);
    expect(isPersonalFreshList({ kind: "for-you" })).toBe(true);
    expect(isPersonalFreshList({ kind: "snaps", hideAutomated: true })).toBe(false);
    expect(freshOrderOf({ kind: "posts", sort: "hot", scope: { kind: "all" } })).toBe("ranked");
    expect(freshOrderOf({ kind: "for-you" })).toBe("ranked");
    expect(freshOrderOf({ kind: "posts", sort: "new", scope: { kind: "all" } })).toBe("chronological");
    expect(freshOrderOf({ kind: "following" })).toBe("chronological");
  });
});

describe("newerCount", () => {
  it("chronological: what comes before the reader's first item", () => {
    const fresh = [item("9", "t"), item("8", "t"), item("5", "t"), item("4", "t")];
    expect(newerCount("chronological", known(["5", "4", "3"]), fresh)).toEqual({ count: 2, more: false });
    expect(newerCount("chronological", known(["9", "8", "5"]), fresh)).toEqual({ count: 0, more: false });
  });

  it("chronological: the first item not on the fresh page means more than it shows", () => {
    expect(newerCount("chronological", known(["2", "1"]), [item("9", "t"), item("8", "t")])).toEqual({ count: 2, more: true });
  });

  it("chronological: items the reader already has are not counted (a reblog of a shown post)", () => {
    expect(newerCount("chronological", known(["5", "7"]), [item("7", "t"), item("6", "t"), item("5", "t")])).toEqual({ count: 1, more: false });
  });

  it("ranked: only posts made after the list was read, not already shown; a re-ranking is not new", () => {
    const asOf = "2026-12-26T10:00:00.000Z";
    const fresh = [item("3", "2026-12-26T09:00:00.000Z"), item("9", "2026-12-26T10:30:00.000Z"), item("1", "2026-12-26T08:00:00.000Z"), item("8", "2026-12-26T09:59:00.000Z")];
    expect(newerCount("ranked", known(["1", "2", "3"], asOf), fresh)).toEqual({ count: 1, more: false });
    expect(newerCount("ranked", known(["3", "1"], asOf), [item("1", "2026-12-25T00:00:00.000Z"), item("3", "2026-12-25T00:00:00.000Z")])).toEqual({ count: 0, more: false });
  });

  it("an empty list: everything on the fresh page is new", () => {
    expect(newerCount("chronological", { keys: new Set(), first: null, asOf: "2026-12-26T10:00:00.000Z" }, [item("1", "t")])).toEqual({ count: 1, more: false });
  });
});

describe("check items", () => {
  it("posts by id, snaps by author/permlink, as their lists key them", () => {
    expect(postFreshItems([{ id: 42, createdAt: "2026-12-26T10:00:00.000Z" } as PostSummary])).toEqual([{ key: "42", at: "2026-12-26T10:00:00.000Z" }]);
    expect(snapFreshItems([{ author: { name: "alice" }, permlink: "s1", createdAt: "x" } as SnapSummary])).toEqual([{ key: "alice/s1", at: "x" }]);
  });
});

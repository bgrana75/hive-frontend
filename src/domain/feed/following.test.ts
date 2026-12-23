import { describe, expect, it } from "vitest";

import { followedAuthors, followingEmptyReason, followingTag } from "./following";

describe("followedAuthors", () => {
  it("is the on-chain list, sorted and unique", () => {
    expect(followedAuthors({ following: ["carol", "bob", "carol"], muted: [] }, [])).toEqual(["bob", "carol"]);
  });

  it("drops the user's own mutes and the accounts their followed mute lists mute", () => {
    expect(followedAuthors({ following: ["bob", "carol", "dave"], muted: ["carol"], listMuted: ["dave", "eve"] }, [])).toEqual(["bob"]);
  });

  it("adds follows made here before HafSQL has them, drops unfollows made here", () => {
    const pending = [
      { kind: "follow" as const, target: "dave", value: 1 },
      { kind: "follow" as const, target: "bob", value: 0 },
      // Not a follow: ignored.
      { kind: "community" as const, target: "hive-1", value: 1 },
      { kind: "vote" as const, target: "erin/post", value: 10_000 },
    ];
    expect(followedAuthors({ following: ["bob", "carol"], muted: [] }, pending)).toEqual(["carol", "dave"]);
  });

  it("leaves out anyone the user mutes, even when followed", () => {
    expect(followedAuthors({ following: ["bob", "carol"], muted: ["carol", "zed"] }, [])).toEqual(["bob"]);
  });

  it("is empty for someone who follows nobody", () => {
    expect(followedAuthors({ following: [], muted: ["zed"] }, [])).toEqual([]);
  });
});

describe("followingTag", () => {
  it("is per account", () => {
    expect(followingTag("alice")).toBe("following:alice");
    expect(followingTag("alice")).not.toBe(followingTag("bob"));
  });
});

describe("followingEmptyReason", () => {
  const page = (count: number) => ({ posts: Array.from({ length: count }, () => ({}) as never), nextCursor: null, asOf: "2026-12-22T00:00:00.000Z" });
  it("tells logged out, follows nobody and no recent posts apart; null when there are posts", () => {
    expect(followingEmptyReason({ status: "not-logged-in" })).toBe("logged-out");
    expect(followingEmptyReason({ status: "ok", followingCount: 0, page: page(0) })).toBe("no-follows");
    expect(followingEmptyReason({ status: "ok", followingCount: 12, page: page(0) })).toBe("no-posts");
    expect(followingEmptyReason({ status: "ok", followingCount: 12, page: page(3) })).toBeNull();
  });
});

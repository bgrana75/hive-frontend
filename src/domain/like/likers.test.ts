import { describe, expect, it } from "vitest";

import { toUserRef } from "@/domain/user/user";

import { likersCursor, likersQuerySchema, parseLikersCursor, withViewerLike, type Liker } from "./like";

/** Who liked: the keyset cursor, the query, and the viewer's own like shown at once. */

const liker = (name: string, likedAt = "2026-12-23T10:00:00.000Z"): Liker => ({ liker: toUserRef(name), likedAt });

describe("the likers cursor", () => {
  it("is the like's time and account, and reads back", () => {
    const cursor = likersCursor(liker("alice", "2026-12-23T10:00:05.123Z"));
    expect(cursor).toBe("2026-12-23T10:00:05.123Z~alice");
    expect(parseLikersCursor(cursor)).toEqual({ likedAt: "2026-12-23T10:00:05.123Z", account: "alice" });
  });

  it("refuses anything else", () => {
    expect(parseLikersCursor("12345~alice")).toBeNull();
    expect(parseLikersCursor("2026-12-23T10:00:05Z~Not Valid")).toBeNull();
    expect(parseLikersCursor("2026-12-23T10:00:05Z")).toBeNull();
  });

  it("the query: a valid item and an optional cursor", () => {
    expect(likersQuerySchema.parse({ author: "bob", permlink: "p" })).toEqual({ author: "bob", permlink: "p", cursor: null });
    expect(likersQuerySchema.safeParse({ author: "bob", permlink: "p", cursor: "x".repeat(81) }).success).toBe(false);
  });
});

describe("withViewerLike", () => {
  const list = [liker("carol"), liker("me", "2026-12-22T10:00:00.000Z"), liker("dave")];

  it("puts the viewer's like first, keeping its time, when they like it", () => {
    expect(withViewerLike(list, "me", true, "now").map(({ liker: l }) => l.name)).toEqual(["me", "carol", "dave"]);
    expect(withViewerLike(list, "me", true, "now")[0].likedAt).toBe("2026-12-22T10:00:00.000Z");
  });

  it("adds a just-made like the index does not have yet, and drops a just-removed one", () => {
    const fresh = withViewerLike([liker("carol")], "me", true, "2026-12-23T12:00:00.000Z");
    expect(fresh.map(({ liker: l }) => l.name)).toEqual(["me", "carol"]);
    expect(fresh[0].likedAt).toBe("2026-12-23T12:00:00.000Z");
    expect(withViewerLike(list, "me", false, "now").map(({ liker: l }) => l.name)).toEqual(["carol", "dave"]);
  });

  it("logged out: the list as read", () => {
    expect(withViewerLike(list, null, false, "now")).toEqual(list);
  });
});

import { describe, expect, it } from "vitest";

import { toCommunityRef } from "@/domain/community/community";

import { postMetaPlace } from "./post-meta";

const community = toCommunityRef("hive-194913", "Photography Lovers");
const topic = { tag: "photography", url: "/t/photography" };
const crossPost = { by: { name: "alice" }, community: null } as never;

describe("postMetaPlace (the right end of a post's meta line)", () => {
  it("is the community for a post in one, the topic for a post in none, else nothing", () => {
    expect(postMetaPlace({ community, topic: null }, false)).toBe("community");
    expect(postMetaPlace({ community: null, topic }, false)).toBe("topic");
    expect(postMetaPlace({ community: null, topic: null }, false)).toBeNull();
  });

  it("does not repeat the community on its own page, except for a cross-post's original", () => {
    expect(postMetaPlace({ community, topic }, true)).toBeNull();
    expect(postMetaPlace({ community, topic: null, crossPost }, true)).toBe("community");
  });
});

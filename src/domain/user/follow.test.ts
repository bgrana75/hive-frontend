import { describe, expect, it } from "vitest";

import { communityMembershipInputSchema, communityMembershipOperation } from "@/domain/community/community";

import { followInputSchema, followOperation } from "./follow";

/** The exact JSON of real operations, as found in HafSQL (docs/HAFSQL_NOTES.md). */
describe("follow and community custom_json", () => {
  it("follow: what [\"blog\"]; unfollow: what []; signed with the follower's posting authority", () => {
    expect(followOperation("alice", { following: "bob", follow: true })).toEqual([
      "custom_json",
      { required_auths: [], required_posting_auths: ["alice"], id: "follow", json: '["follow",{"follower":"alice","following":"bob","what":["blog"]}]' },
    ]);
    expect(followOperation("alice", { following: "bob", follow: false })[1].json).toBe('["follow",{"follower":"alice","following":"bob","what":[]}]');
  });

  it("community: subscribe and unsubscribe", () => {
    expect(communityMembershipOperation("alice", { community: "hive-193552", subscribe: true })).toEqual([
      "custom_json",
      { required_auths: [], required_posting_auths: ["alice"], id: "community", json: '["subscribe",{"community":"hive-193552"}]' },
    ]);
    expect(communityMembershipOperation("alice", { community: "hive-130906", subscribe: false })[1].json).toBe('["unsubscribe",{"community":"hive-130906"}]');
  });

  it("refuses invalid targets", () => {
    expect(followInputSchema.safeParse({ following: "Bob!", follow: true }).success).toBe(false);
    expect(followInputSchema.safeParse({ following: "bob", follow: "yes" }).success).toBe(false);
    expect(communityMembershipInputSchema.safeParse({ community: "photography", subscribe: true }).success).toBe(false);
    expect(communityMembershipInputSchema.safeParse({ community: "hive-12", subscribe: true }).success).toBe(true);
  });
});

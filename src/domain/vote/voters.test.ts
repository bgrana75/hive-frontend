import { describe, expect, it } from "vitest";

import { toUserRef } from "@/domain/user/user";

import { parseVotersCursor, pinVoter, voteShareMilliHbd, votersCursor, votersQuerySchema, type Voter } from "./vote";

/** Who voted: each vote's share of the payout, the keyset cursor, and the viewer's own vote pinned first. */

const voter = (name: string, weight: number, rshares: number, votedAt = "2026-12-23T10:00:00.000Z"): Voter => ({ voter: toUserRef(name), weight, rshares, votedAt });

describe("voteShareMilliHbd", () => {
  it("is the vote's rshares over the net rshares, times the payout", () => {
    // $2.01 pending; alice cast 3/4 of the net rshares, bob 1/4.
    expect(voteShareMilliHbd(3e12, 4e12, 2010)).toBe(1508);
    expect(voteShareMilliHbd(1e12, 4e12, 2010)).toBe(503);
  });

  it("is negative for a downvote, and the shares add up to the payout", () => {
    const votes = [5e12, 1e12, -2e12];
    const net = votes.reduce((sum, value) => sum + value, 0);
    const shares = votes.map((rshares) => voteShareMilliHbd(rshares, net, 4000));
    expect(shares).toEqual([5000, 1000, -2000]);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(4000);
  });

  it("is 0 when nothing is paid: no payout, or votes that cancel out", () => {
    expect(voteShareMilliHbd(1e12, 4e12, 0)).toBe(0);
    expect(voteShareMilliHbd(1e12, 0, 1000)).toBe(0);
    expect(voteShareMilliHbd(1e12, -5e11, 1000)).toBe(0);
    expect(voteShareMilliHbd(Number.NaN, 4e12, 1000)).toBe(0);
  });
});

describe("the voters keyset cursor", () => {
  it("biggest first: the size of the vote's rshares (a downvote's too) and the account", () => {
    const cursor = votersCursor("value", voter("alice", -5000, -120018215077324));
    expect(cursor).toBe("120018215077324~alice");
    expect(parseVotersCursor("value", cursor)).toEqual({ key: "120018215077324", voter: "alice" });
  });

  it("newest first: the time and the account", () => {
    const cursor = votersCursor("newest", voter("bob.xyz", 10000, 1, "2026-10-24T11:03:57.000Z"));
    expect(parseVotersCursor("newest", cursor)).toEqual({ key: "2026-10-24T11:03:57.000Z", voter: "bob.xyz" });
  });

  it("refuses a cursor made for the other sort, or anything else", () => {
    expect(parseVotersCursor("newest", "120018215077324~alice")).toBeNull();
    expect(parseVotersCursor("value", "2026-10-24T11:03:57.000Z~alice")).toBeNull();
    expect(parseVotersCursor("value", "1~Not An Account")).toBeNull();
    expect(parseVotersCursor("value", "1; DROP TABLE~alice")).toBeNull();
    expect(parseVotersCursor("value", "alice")).toBeNull();
  });

  it("the query: a valid item, a sort (biggest by default) and an optional cursor", () => {
    expect(votersQuerySchema.parse({ author: "bob", permlink: "p-1" })).toEqual({ author: "bob", permlink: "p-1", sort: "value", cursor: null });
    expect(votersQuerySchema.safeParse({ author: "Bob", permlink: "p" }).success).toBe(false);
    expect(votersQuerySchema.safeParse({ author: "bob", permlink: "p", sort: "random" }).success).toBe(false);
  });
});

describe("pinVoter", () => {
  it("puts the viewer's own vote first and does not repeat it", () => {
    const list = [voter("big", 10000, 9e12), voter("me", 5000, 1e12), voter("small", 100, 1e9)];
    expect(pinVoter(list, list[1]).map(({ voter: v }) => v.name)).toEqual(["me", "big", "small"]);
    expect(pinVoter(list, voter("me", 5000, 1e12)).map(({ voter: v }) => v.name)).toEqual(["me", "big", "small"]);
  });

  it("adds it when it is not on the loaded page, and leaves the list alone without one", () => {
    const list = [voter("big", 10000, 9e12)];
    expect(pinVoter(list, voter("me", -10000, -1e12)).map(({ voter: v }) => v.name)).toEqual(["me", "big"]);
    expect(pinVoter(list, null)).toEqual(list);
  });
});

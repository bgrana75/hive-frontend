import { describe, expect, it, vi } from "vitest";

import { MAX_VOTE_COUNT_TARGETS, shownVoteCount } from "@/domain/vote/vote";

import { createVoteCountStore, type VoteCountStoreDeps } from "./vote-count-store";

/** The page's live vote counts: one batched request (split at the limit), each item asked once, failures are "unknown". */

const immediate = (run: () => void) => {
  setTimeout(run, 0);
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("the vote count store", () => {
  it("asks for every badge on the page in one request, and each item only once", async () => {
    const fetchCounts = vi.fn(async () => ({ "bob/p1": 3, "bob/p2": 0 }));
    const store = createVoteCountStore({ fetchCounts, schedule: immediate });
    store.register({ author: "bob", permlink: "p1" });
    store.register({ author: "bob", permlink: "p2" });
    store.register({ author: "bob", permlink: "p1" });
    expect(store.get("bob/p1")).toBeUndefined();
    await settle();
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    expect(fetchCounts).toHaveBeenCalledWith([
      { author: "bob", permlink: "p1" },
      { author: "bob", permlink: "p2" },
    ]);
    expect(store.get("bob/p1")).toBe(3);
    expect(store.get("bob/p2")).toBe(0);
    store.register({ author: "bob", permlink: "p1" });
    await settle();
    expect(fetchCounts).toHaveBeenCalledTimes(1);
  });

  it("splits a long page at the request limit; an item the answer leaves out has no votes", async () => {
    const fetchCounts = vi.fn<VoteCountStoreDeps["fetchCounts"]>(async () => ({}));
    const store = createVoteCountStore({ fetchCounts, schedule: immediate });
    for (let i = 0; i < MAX_VOTE_COUNT_TARGETS + 5; i++) store.register({ author: "bob", permlink: `p${i}` });
    await settle();
    expect(fetchCounts.mock.calls.map(([targets]) => targets.length)).toEqual([MAX_VOTE_COUNT_TARGETS, 5]);
    expect(store.get("bob/p0")).toBe(0);
  });

  it("a failed request leaves the counts unknown (null) and tells the badges", async () => {
    const store = createVoteCountStore({ fetchCounts: async () => null, schedule: immediate });
    const listener = vi.fn();
    store.subscribe("bob/p1", listener);
    store.register({ author: "bob", permlink: "p1" });
    await settle();
    expect(store.get("bob/p1")).toBeNull();
    expect(listener).toHaveBeenCalled();
  });
});

describe("shownVoteCount", () => {
  it("the live count plus the viewer's change, never below 0; unknown stays unknown", () => {
    expect(shownVoteCount(10, 1)).toBe(11);
    expect(shownVoteCount(10, -1)).toBe(9);
    expect(shownVoteCount(0, -1)).toBe(0);
    expect(shownVoteCount(null, 1)).toBeNull();
    expect(shownVoteCount(undefined, 0)).toBeNull();
  });
});

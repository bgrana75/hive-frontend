import { describe, expect, it, vi } from "vitest";

import type { VotePower } from "@/domain/vote/vote";
import { displayedVote } from "@/domain/vote/vote-state";

import { createVoteStore, type VoteStoreDeps } from "./vote-store";

const alice = { account: "alice", signing: "wallet" as const };
const power: VotePower = { upMana: 1e12, upMax: 1e12, downMana: 2.5e11, downMax: 2.5e11, rcPercent: 90, reserveRate: 10, hbdPerRshare: 1e-12, asOf: "" };
const TX = { ok: true as const, value: { txId: "a".repeat(40), recorded: true } };

function setup(overrides: Partial<VoteStoreDeps> = {}) {
  const timers: { run: () => void; ms: number }[] = [];
  let clock = 1_000_000;
  const deps = {
    fetchVotes: vi.fn<VoteStoreDeps["fetchVotes"]>(async () => ({})),
    loadContext: vi.fn<VoteStoreDeps["loadContext"]>(async () => ({ power, preferences: { upPercent: 50, downPercent: 100 } })),
    send: vi.fn<VoteStoreDeps["send"]>(async () => TX),
    savePreferences: vi.fn<VoteStoreDeps["savePreferences"]>(async () => undefined),
    onError: vi.fn<VoteStoreDeps["onError"]>(),
    schedule: (run: () => void, ms: number) => timers.push({ run, ms }),
    now: () => clock,
    ...overrides,
  };
  const store = createVoteStore(deps);
  const flush = async () => {
    while (timers.length > 0) {
      const timer = timers.shift();
      if (timer && timer.ms > 50) clock += timer.ms;
      timer?.run();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { deps, store, flush, timers, advance: (ms: number) => (clock += ms) };
}

describe("the vote store", () => {
  it("reads the viewer's votes for every badge on the page in one batched request", async () => {
    const { deps, store, flush } = setup({ fetchVotes: vi.fn(async () => ({ "bob/p1": { weight: 10_000, rshares: 5 }, "bob/p2": null })) });
    store.setSender(alice);
    store.register({ author: "bob", permlink: "p1" }, 100);
    store.register({ author: "bob", permlink: "p2" }, 200);
    await flush();
    expect(deps.fetchVotes).toHaveBeenCalledTimes(1);
    expect(deps.fetchVotes).toHaveBeenCalledWith([
      { author: "bob", permlink: "p1" },
      { author: "bob", permlink: "p2" },
    ]);
    expect(displayedVote(store.get("bob/p1")!).direction).toBe("up");
    expect(displayedVote(store.get("bob/p2")!).direction).toBeNull();
  });

  it("asks nothing while logged out, and degrades to 'no vote' when the state cannot be read", async () => {
    const { deps, store, flush } = setup({ fetchVotes: vi.fn(async () => null) });
    store.register({ author: "bob", permlink: "p1" }, 100);
    await flush();
    expect(deps.fetchVotes).not.toHaveBeenCalled();
    store.setSender(alice);
    await flush();
    expect(deps.fetchVotes).toHaveBeenCalledTimes(1);
    expect(store.get("bob/p1")?.loaded).toBe(false);
  });

  it("votes optimistically with an estimate, confirms on success", async () => {
    const { deps, store, flush } = setup();
    store.register({ author: "bob", permlink: "p1" }, 1_000);
    const voting = store.vote("bob/p1", 10_000, alice);
    await flush();
    await voting;
    expect(deps.send).toHaveBeenCalledWith(alice, { author: "bob", permlink: "p1", weight: 10_000 });
    const shown = displayedVote(store.get("bob/p1")!);
    expect(shown).toMatchObject({ direction: "up", estimated: true });
    expect(shown.payout).toBeGreaterThan(1_000);
    expect(deps.loadContext).toHaveBeenCalledTimes(1);
  });

  it("rolls back and reports the chain's reason when the vote is refused", async () => {
    const { deps, store, flush } = setup({ send: vi.fn(async () => ({ ok: false as const, error: "vote-changes-exhausted" as const })) });
    store.register({ author: "bob", permlink: "p1" }, 1_000);
    const voting = store.vote("bob/p1", -10_000, alice);
    await flush();
    await voting;
    expect(displayedVote(store.get("bob/p1")!)).toEqual({ weight: 0, direction: null, payout: 1_000, estimated: false, countDelta: 0 });
    expect(deps.onError).toHaveBeenCalledWith("vote-changes-exhausted");
  });

  it("spaces votes by the chain's 3-second minimum", async () => {
    const { deps, store, flush, timers } = setup();
    store.register({ author: "bob", permlink: "p1" }, 0);
    store.register({ author: "bob", permlink: "p2" }, 0);
    await store.vote("bob/p1", 10_000, alice);
    const second = store.vote("bob/p2", 10_000, alice);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(timers.some((timer) => timer.ms > 2_000 && timer.ms <= 3_000)).toBe(true);
    await flush();
    await second;
    expect(deps.send).toHaveBeenCalledTimes(2);
  });

  it("loads the vote context once, and saves new starting weights", async () => {
    const { deps, store } = setup();
    store.setSender(alice);
    await Promise.all([store.ensureContext(), store.ensureContext()]);
    expect(deps.loadContext).toHaveBeenCalledTimes(1);
    store.setPreferences({ upPercent: 25, downPercent: 100 });
    expect(store.context()?.preferences.upPercent).toBe(25);
    expect(deps.savePreferences).toHaveBeenCalledWith({ upPercent: 25, downPercent: 100 });
  });

  it("forgets the previous viewer's votes when the account changes", async () => {
    const { store, flush } = setup({ fetchVotes: vi.fn(async () => ({ "bob/p1": { weight: 10_000, rshares: 5 } })) });
    store.setSender(alice);
    store.register({ author: "bob", permlink: "p1" }, 100);
    await flush();
    store.setSender(null);
    expect(displayedVote(store.get("bob/p1")!).direction).toBeNull();
    expect(store.context()).toBeNull();
  });
});

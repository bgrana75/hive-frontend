import { describe, expect, it } from "vitest";

import type { RequestState } from "./account-creation";
import { BROADCAST_SETTLE_MS, MAX_BROADCASTS, nextStep, type StepFacts } from "./creation-machine";

const NOW = new Date("2026-12-23T12:00:00Z");
const facts = (overrides: Partial<StepFacts>): StepFacts => ({
  state: "waiting",
  hasKeys: false,
  broadcasts: 0,
  lastBroadcastAt: null,
  chain: "absent",
  tokens: 1,
  linked: false,
  now: NOW,
  ...overrides,
});

describe("nextStep, rule by rule", () => {
  it("does nothing for finished requests, and links a created one that is not linked", () => {
    expect(nextStep(facts({ state: "cancelled" }))).toEqual({ do: "none" });
    expect(nextStep(facts({ state: "failed" }))).toEqual({ do: "none" });
    expect(nextStep(facts({ state: "created", linked: true }))).toEqual({ do: "none" });
    expect(nextStep(facts({ state: "created", linked: false }))).toEqual({ do: "link" });
  });

  it("starts the head of the queue only with a token and a free name", () => {
    expect(nextStep(facts({}))).toEqual({ do: "start" });
    expect(nextStep(facts({ tokens: 0 }))).toEqual({ do: "wait", reason: "no-tokens" });
    expect(nextStep(facts({ tokens: null }))).toEqual({ do: "wait", reason: "chain-unknown" });
    expect(nextStep(facts({ chain: "unknown" }))).toEqual({ do: "wait", reason: "chain-unknown" });
    expect(nextStep(facts({ chain: "other" }))).toEqual({ do: "fail", reason: "name-taken" });
  });

  it("generates keys once, before any broadcast", () => {
    expect(nextStep(facts({ state: "creating" }))).toEqual({ do: "generate-keys" });
    // Keys missing after a recorded broadcast cannot happen; it is never "fixed" with new keys.
    expect(nextStep(facts({ state: "creating", broadcasts: 1 }))).toEqual({ do: "wait", reason: "inconsistent" });
  });

  it("broadcasts with stored keys, waits for a recorded attempt to settle, and retries a bounded number of times", () => {
    const creating = { state: "creating" as RequestState, hasKeys: true };
    expect(nextStep(facts(creating))).toEqual({ do: "broadcast" });
    const recent = new Date(NOW.getTime() - BROADCAST_SETTLE_MS + 1);
    expect(nextStep(facts({ ...creating, broadcasts: 1, lastBroadcastAt: recent }))).toEqual({ do: "wait", reason: "broadcast-pending" });
    const settled = new Date(NOW.getTime() - BROADCAST_SETTLE_MS);
    expect(nextStep(facts({ ...creating, broadcasts: 1, lastBroadcastAt: settled }))).toEqual({ do: "broadcast" });
    expect(nextStep(facts({ ...creating, broadcasts: MAX_BROADCASTS, lastBroadcastAt: settled }))).toEqual({ do: "fail", reason: "broadcast-failed" });
    expect(nextStep(facts({ ...creating, tokens: 0 }))).toEqual({ do: "wait", reason: "no-tokens" });
  });

  it("finishes when the chain has the account with our keys, fails when it has other keys", () => {
    expect(nextStep(facts({ state: "creating", hasKeys: true, broadcasts: 1, chain: "ours" }))).toEqual({ do: "finish" });
    expect(nextStep(facts({ state: "creating", hasKeys: true, broadcasts: 1, chain: "other" }))).toEqual({ do: "fail", reason: "name-taken" });
    expect(nextStep(facts({ state: "creating", hasKeys: false, chain: "ours" }))).toEqual({ do: "wait", reason: "inconsistent" });
    expect(nextStep(facts({ state: "creating", hasKeys: true, chain: "unknown" }))).toEqual({ do: "wait", reason: "chain-unknown" });
  });
});

/**
 * A simulation of the job against a fake store and a fake chain, crashing at every point the real
 * job can stop (a process kill between any two writes or calls). After each crash the job starts
 * again from what is stored. Invariants: the account ends created with OUR stored keys, exactly
 * one token is spent, and the chain never holds an account whose keys the store does not have.
 */
type CrashPoint =
  | "after-start"
  | "before-keys-commit"
  | "after-keys-commit"
  | "after-broadcast-recorded"
  | "after-send-before-answer"
  | "after-confirm-before-created"
  | "after-created-before-link";

interface World {
  store: { state: RequestState; keys: string | null; broadcasts: number; lastBroadcastAt: Date | null; linked: boolean };
  chain: { account: string | null; tokens: number; landed: number };
  clock: number;
  keyCounter: number;
}

class Crash extends Error {}

function runOnce(world: World, crashAt: CrashPoint | null, options: { dropFirstBroadcast?: boolean } = {}) {
  const crash = (point: CrashPoint) => {
    if (point === crashAt) throw new Crash(point);
  };
  for (let guard = 0; guard < 20; guard += 1) {
    const { store, chain } = world;
    const chainFact = chain.account === null ? "absent" : chain.account === store.keys ? "ours" : "other";
    const step = nextStep({
      state: store.state,
      hasKeys: store.keys !== null,
      broadcasts: store.broadcasts,
      lastBroadcastAt: store.lastBroadcastAt,
      chain: chainFact,
      tokens: chain.tokens,
      linked: store.linked,
      now: new Date(world.clock),
    });
    switch (step.do) {
      case "none":
      case "wait":
      case "fail":
        return step;
      case "start":
        store.state = "creating";
        crash("after-start");
        break;
      case "generate-keys": {
        world.keyCounter += 1;
        const generated = `keys-${world.keyCounter}`;
        crash("before-keys-commit");
        store.keys = generated;
        crash("after-keys-commit");
        break;
      }
      case "broadcast": {
        store.broadcasts += 1;
        store.lastBroadcastAt = new Date(world.clock);
        crash("after-broadcast-recorded");
        const dropped = options.dropFirstBroadcast && store.broadcasts === 1;
        if (!dropped && chain.account === null && chain.tokens > 0) {
          chain.account = store.keys;
          chain.tokens -= 1;
          chain.landed += 1;
        }
        crash("after-send-before-answer");
        break;
      }
      case "finish":
        crash("after-confirm-before-created");
        store.state = "created";
        crash("after-created-before-link");
        break;
      case "link":
        store.linked = true;
        break;
    }
  }
  throw new Error("no progress");
}

const POINTS: CrashPoint[] = [
  "after-start",
  "before-keys-commit",
  "after-keys-commit",
  "after-broadcast-recorded",
  "after-send-before-answer",
  "after-confirm-before-created",
  "after-created-before-link",
];

function simulate(crashAt: CrashPoint | null, options: { dropFirstBroadcast?: boolean } = {}) {
  const world: World = {
    store: { state: "waiting", keys: null, broadcasts: 0, lastBroadcastAt: null, linked: false },
    chain: { account: null, tokens: 3, landed: 0 },
    clock: NOW.getTime(),
    keyCounter: 0,
  };
  let crashed = false;
  for (let run = 0; run < 12; run += 1) {
    try {
      runOnce(world, crashed ? null : crashAt, options);
    } catch (error) {
      if (!(error instanceof Crash)) throw error;
      crashed = true;
    }
    // The chain never holds an account whose keys we do not have stored.
    if (world.chain.account !== null) expect(world.chain.account).toBe(world.store.keys);
    if (world.store.state === "created" && world.store.linked) break;
    world.clock += BROADCAST_SETTLE_MS + 10_000;
  }
  return world;
}

describe("crash safety (simulated job runs)", () => {
  it.each([null, ...POINTS])("crash %s: created once, with stored keys, one token spent", (point) => {
    const world = simulate(point);
    expect(world.store.state).toBe("created");
    expect(world.store.linked).toBe(true);
    expect(world.chain.account).toBe(world.store.keys);
    expect(world.chain.landed).toBe(1);
    expect(world.chain.tokens).toBe(2);
  });

  it("re-broadcasts with the same keys when a broadcast never landed", () => {
    const world = simulate(null, { dropFirstBroadcast: true });
    expect(world.store.state).toBe("created");
    expect(world.store.broadcasts).toBe(2);
    expect(world.keyCounter).toBe(1);
    expect(world.chain.landed).toBe(1);
  });

  it("never generates keys twice once a broadcast is recorded", () => {
    for (const point of POINTS) expect(simulate(point).keyCounter, point).toBeLessThanOrEqual(point === "before-keys-commit" ? 2 : 1);
  });
});

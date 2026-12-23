import { describe, expect, it, vi } from "vitest";

import { shownToggle } from "@/lib/optimistic-toggle";

import { createFlagStore, type FlagStoreDeps } from "./flag-store";

const alice = { account: "alice", signing: "server" as const };

function setup(overrides: Partial<FlagStoreDeps> = {}) {
  const timers: (() => void)[] = [];
  const deps = {
    fetchFlags: vi.fn<FlagStoreDeps["fetchFlags"]>(async () => ({ follows: { bob: true }, communities: { "hive-1": false } })),
    send: vi.fn<FlagStoreDeps["send"]>(async () => ({ ok: true as const, value: { txId: "a".repeat(40), recorded: true } })),
    onError: vi.fn<FlagStoreDeps["onError"]>(),
    schedule: (run: () => void) => timers.push(run),
    ...overrides,
  };
  const store = createFlagStore(deps);
  const flush = async () => {
    while (timers.length > 0) {
      timers.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { deps, store, flush };
}

describe("the follow / join store", () => {
  it("reads every button's state in one request, split by kind", async () => {
    const { deps, store, flush } = setup();
    store.setSender(alice);
    store.register("follow", "bob");
    store.register("community", "hive-1");
    store.register("follow", "bob");
    await flush();
    expect(deps.fetchFlags).toHaveBeenCalledTimes(1);
    expect(deps.fetchFlags).toHaveBeenCalledWith({ follows: ["bob"], communities: ["hive-1"], saves: [], reblogs: [] });
    expect(shownToggle(store.get("follow:bob")!)).toBe(true);
    expect(shownToggle(store.get("community:hive-1")!)).toBe(false);
  });

  it("reblogs: asked in the same request, sent with the post key, rolled back on failure", async () => {
    const { deps, store, flush } = setup({
      fetchFlags: vi.fn(async () => ({ follows: {}, communities: null, reblogs: { "bob/p": false } })),
      send: vi.fn(async () => ({ ok: false as const, error: "rate-limited" as const })),
    });
    store.setSender(alice);
    store.register("reblog", "bob/p");
    await flush();
    expect(deps.fetchFlags).toHaveBeenCalledWith({ follows: [], communities: [], saves: [], reblogs: ["bob/p"] });
    expect(store.get("reblog:bob/p")?.known).toBe(false);
    await store.toggle("reblog", "bob/p", alice);
    expect(deps.send).toHaveBeenCalledWith(alice, "reblog", "bob/p", true);
    expect(shownToggle(store.get("reblog:bob/p")!)).toBe(false);
    expect(deps.onError).toHaveBeenCalledWith("rate-limited", "reblog");
  });

  it("shows 'off' when the state is unknown (degraded), and a press then turns it on", async () => {
    const { deps, store, flush } = setup({ fetchFlags: vi.fn(async () => ({ follows: null, communities: null })) });
    store.setSender(alice);
    store.register("follow", "bob");
    await flush();
    expect(shownToggle(store.get("follow:bob")!)).toBe(false);
    await store.toggle("follow", "bob", alice);
    expect(deps.send).toHaveBeenCalledWith(alice, "follow", "bob", true);
    expect(shownToggle(store.get("follow:bob")!)).toBe(true);
  });

  it("unfollows when on, and rolls back with the error on failure", async () => {
    const { deps, store, flush } = setup({ send: vi.fn(async () => ({ ok: false as const, error: "authority-missing" as const })) });
    store.setSender(alice);
    store.register("follow", "bob");
    await flush();
    await store.toggle("follow", "bob", alice);
    expect(deps.send).toHaveBeenCalledWith(alice, "follow", "bob", false);
    expect(shownToggle(store.get("follow:bob")!)).toBe(true);
    expect(deps.onError).toHaveBeenCalledWith("authority-missing", "follow");
  });

  it("logged out: no request", async () => {
    const { deps, store, flush } = setup();
    store.register("community", "hive-1");
    await flush();
    expect(deps.fetchFlags).not.toHaveBeenCalled();
  });
});

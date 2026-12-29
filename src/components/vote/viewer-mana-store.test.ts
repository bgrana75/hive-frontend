import { describe, expect, it, vi } from "vitest";

import type { ViewerMana } from "@/domain/vote/vote";

import { createViewerManaStore, MANA_REFRESH_MS } from "./viewer-mana-store";

const mana = (current: number): ViewerMana => ({ voting: { currentMana: current, lastUpdate: 0, max: 100 }, rc: null });

describe("viewer mana store", () => {
  it("reads once per account and then not again within the refresh time, unless forced", async () => {
    let now = 1_000;
    const load = vi.fn().mockResolvedValue(mana(50));
    const store = createViewerManaStore({ load, now: () => now });
    await Promise.all([store.refresh("alice"), store.refresh("alice")]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.get("alice")).toEqual(mana(50));
    await store.refresh("alice");
    expect(load).toHaveBeenCalledTimes(1);
    await store.refresh("alice", true);
    expect(load).toHaveBeenCalledTimes(2);
    now += MANA_REFRESH_MS;
    await store.refresh("alice");
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("never hands one account's bars to another", async () => {
    const store = createViewerManaStore({ load: vi.fn().mockResolvedValue(mana(50)) });
    await store.refresh("alice");
    expect(store.get("bob")).toBeNull();
  });

  it("keeps the last good value when a read fails; nothing when the first one does", async () => {
    let now = 0;
    const load = vi.fn().mockResolvedValueOnce(mana(50)).mockRejectedValue(new Error("unavailable"));
    const store = createViewerManaStore({ load, now: () => now });
    await store.refresh("alice");
    now += MANA_REFRESH_MS;
    await store.refresh("alice");
    expect(store.get("alice")).toEqual(mana(50));
    await store.refresh("bob");
    expect(store.get("bob")).toBeNull();
  });

  it("tells subscribers when a read ends", async () => {
    const store = createViewerManaStore({ load: vi.fn().mockResolvedValue(mana(50)) });
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    await store.refresh("alice");
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    await store.refresh("alice", true);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

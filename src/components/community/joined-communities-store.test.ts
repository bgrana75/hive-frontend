import { describe, expect, it, vi } from "vitest";

import { toCommunityRef } from "@/domain/community/community";

import { createJoinedCommunitiesStore } from "./joined-communities-store";

const community = (name: string, title: string) => ({ ...toCommunityRef(name, title), subscribers: 10 });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createJoinedCommunitiesStore", () => {
  it("is unknown until the session is known, and empty (null) when logged out, without a read", async () => {
    const fetchJoined = vi.fn(async () => [community("hive-1", "One")]);
    const store = createJoinedCommunitiesStore({ fetchJoined });
    store.subscribe(() => {});
    expect(store.get()).toBeUndefined();
    store.setAccount(null);
    await flush();
    expect(store.get()).toBeNull();
    expect(fetchJoined).not.toHaveBeenCalled();
  });

  it("reads lazily: only once someone shows the list", async () => {
    const fetchJoined = vi.fn(async () => [community("hive-1", "One")]);
    const store = createJoinedCommunitiesStore({ fetchJoined });
    store.setAccount("alice");
    await flush();
    expect(fetchJoined).not.toHaveBeenCalled();
    const listener = vi.fn();
    store.subscribe(listener);
    await flush();
    expect(fetchJoined).toHaveBeenCalledTimes(1);
    expect(store.get()).toEqual([community("hive-1", "One")]);
    expect(listener).toHaveBeenCalled();
    store.subscribe(() => {});
    await flush();
    expect(fetchJoined).toHaveBeenCalledTimes(1);
  });

  it("reads again on refresh, and drops an answer that arrives after the account changed", async () => {
    let resolveFirst: (value: ReturnType<typeof community>[]) => void = () => {};
    const fetchJoined = vi
      .fn<() => Promise<ReturnType<typeof community>[] | null>>()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValue([community("hive-2", "Two")]);
    const store = createJoinedCommunitiesStore({ fetchJoined });
    store.subscribe(() => {});
    store.setAccount("alice");
    store.setAccount("bob");
    await flush();
    resolveFirst([community("hive-1", "Alice's")]);
    await flush();
    expect(store.get()).toEqual([community("hive-2", "Two")]);
    store.refresh();
    await flush();
    expect(fetchJoined).toHaveBeenCalledTimes(3);
  });

  it("shows nothing when the read fails", async () => {
    const store = createJoinedCommunitiesStore({ fetchJoined: async () => Promise.reject(new Error("down")) });
    store.subscribe(() => {});
    store.setAccount("alice");
    await flush();
    expect(store.get()).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";

import { createUnreadStore } from "./unread-store";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the unread notification store", () => {
  it("reads once a badge shows and the account is known, and follows the account", async () => {
    const fetchUnread = vi.fn(async () => 3);
    const store = createUnreadStore({ fetchUnread });
    store.subscribe(() => undefined);
    store.ensure();
    expect(fetchUnread).not.toHaveBeenCalled();
    store.setAccount("alice");
    await flush();
    expect(store.get()).toBe(3);
    store.ensure();
    expect(fetchUnread).toHaveBeenCalledTimes(1);
    store.setAccount(null);
    expect(store.get()).toBeNull();
  });

  it("drops an answer that arrives after the notifications were marked read", async () => {
    let answer: (count: number) => void = () => undefined;
    const store = createUnreadStore({ fetchUnread: () => new Promise((resolve) => (answer = resolve)) });
    store.subscribe(() => undefined);
    store.setAccount("alice");
    store.clear();
    answer(5);
    await flush();
    expect(store.get()).toBe(0);
  });

  it("keeps a clear made before the session was known", async () => {
    const fetchUnread = vi.fn(async () => 5);
    const store = createUnreadStore({ fetchUnread });
    store.subscribe(() => undefined);
    store.clear();
    store.setAccount("alice");
    await flush();
    expect(store.get()).toBe(0);
    expect(fetchUnread).not.toHaveBeenCalled();
  });
});

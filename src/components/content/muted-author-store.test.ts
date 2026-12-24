import { describe, expect, it, vi } from "vitest";

import { createMutedAuthorStore } from "./muted-author-store";

/** The muted-author store: asks each author once per account, nothing logged out, failures show everyone. */

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createMutedAuthorStore", () => {
  it("logged out: asks nothing and mutes nobody", async () => {
    const fetchMuted = vi.fn();
    const store = createMutedAuthorStore({ fetchMuted });
    store.setAccount(null);
    store.ensure(["troll"]);
    await flush();
    expect(fetchMuted).not.toHaveBeenCalled();
    expect(store.isMuted("troll")).toBe(false);
  });

  it("asks each author once and remembers the muted ones", async () => {
    const fetchMuted = vi.fn(async (names: string[]) => Object.fromEntries(names.map((name) => [name, name === "troll"])));
    const store = createMutedAuthorStore({ fetchMuted });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAccount("alice");
    store.ensure(["troll", "bob", "troll"]);
    store.ensure(["bob", "carol"]);
    await flush();
    expect(fetchMuted.mock.calls).toEqual([[["troll", "bob"]], [["carol"]]]);
    expect(store.isMuted("troll")).toBe(true);
    expect(store.isMuted("bob")).toBe(false);
    expect(listener).toHaveBeenCalled();
  });

  it("a new account asks again and drops the old account's late answer; an unreadable answer mutes nobody", async () => {
    const answers: ((value: Record<string, boolean> | null) => void)[] = [];
    const fetchMuted = vi.fn(() => new Promise<Record<string, boolean> | null>((resolve) => answers.push(resolve)));
    const store = createMutedAuthorStore({ fetchMuted });
    store.ensure(["troll"]);
    store.setAccount("alice");
    store.setAccount("bob");
    expect(fetchMuted).toHaveBeenCalledTimes(2);
    answers[0]({ troll: true });
    await flush();
    expect(store.isMuted("troll")).toBe(false);
    answers[1](null);
    await flush();
    expect(store.isMuted("troll")).toBe(false);
  });
});

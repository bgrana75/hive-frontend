import { describe, expect, it, vi } from "vitest";

import { createContentPreferenceStore } from "./content-preference-store";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the content preference store", () => {
  it("is the defaults at once when logged out, without asking", () => {
    const fetchPreferences = vi.fn(async () => ({ hideAutomated: false }));
    const store = createContentPreferenceStore({ fetchPreferences });
    store.setAccount(null);
    store.ensure();
    expect(store.get()).toEqual({ hideAutomated: true });
    expect(fetchPreferences).not.toHaveBeenCalled();
  });

  it("reads once for a logged-in viewer, unknown until then; a failed read is the defaults", async () => {
    const fetchPreferences = vi.fn(async () => ({ hideAutomated: false }));
    const store = createContentPreferenceStore({ fetchPreferences });
    store.setAccount("alice");
    expect(store.get()).toBeUndefined();
    store.ensure();
    store.ensure();
    await flush();
    expect(store.get()).toEqual({ hideAutomated: false });
    expect(fetchPreferences).toHaveBeenCalledTimes(1);

    const failing = createContentPreferenceStore({ fetchPreferences: async () => Promise.reject(new Error("offline")) });
    failing.setAccount("alice");
    failing.ensure();
    await flush();
    expect(failing.get()).toEqual({ hideAutomated: true });
  });

  it("takes a saved change at once and drops an older answer; a new account starts over", async () => {
    let answer: (value: { hideAutomated: boolean }) => void = () => undefined;
    const store = createContentPreferenceStore({ fetchPreferences: () => new Promise((resolve) => (answer = resolve)) });
    store.setAccount("alice");
    store.ensure();
    store.set({ hideAutomated: false });
    answer({ hideAutomated: true });
    await flush();
    expect(store.get()).toEqual({ hideAutomated: false });
    store.setAccount("bob");
    expect(store.get()).toBeUndefined();
  });
});

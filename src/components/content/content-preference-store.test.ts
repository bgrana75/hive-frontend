import { describe, expect, it, vi } from "vitest";

import type { ContentPreferences } from "@/domain/content/content-preference";

import { createContentPreferenceStore } from "./content-preference-store";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the content preference store", () => {
  it("is the defaults at once when logged out, without asking", () => {
    const fetchPreferences = vi.fn(async () => ({ hideAutomated: false, locale: null }));
    const store = createContentPreferenceStore({ fetchPreferences });
    store.setAccount(null);
    store.ensure();
    expect(store.get()).toEqual({ hideAutomated: true, locale: null });
    expect(fetchPreferences).not.toHaveBeenCalled();
  });

  it("reads once for a logged-in viewer, unknown until then; a failed read is the defaults", async () => {
    const fetchPreferences = vi.fn(async () => ({ hideAutomated: false, locale: null }));
    const store = createContentPreferenceStore({ fetchPreferences });
    store.setAccount("alice");
    expect(store.get()).toBeUndefined();
    store.ensure();
    store.ensure();
    await flush();
    expect(store.get()).toEqual({ hideAutomated: false, locale: null });
    expect(fetchPreferences).toHaveBeenCalledTimes(1);

    const failing = createContentPreferenceStore({ fetchPreferences: async () => Promise.reject(new Error("offline")) });
    failing.setAccount("alice");
    failing.ensure();
    await flush();
    expect(failing.get()).toEqual({ hideAutomated: true, locale: null });
  });

  it("takes a saved change at once and drops an older answer; a new account starts over", async () => {
    let answer: (value: ContentPreferences) => void = () => undefined;
    const store = createContentPreferenceStore({ fetchPreferences: () => new Promise((resolve) => (answer = resolve)) });
    store.setAccount("alice");
    store.ensure();
    store.update({ hideAutomated: false });
    answer({ hideAutomated: true, locale: null });
    await flush();
    expect(store.get()).toEqual({ hideAutomated: false, locale: null });
    store.setAccount("bob");
    expect(store.get()).toBeUndefined();
  });

  it("is confirmed only by a real read or a save, never by the defaults after a failed read", async () => {
    const failing = createContentPreferenceStore({ fetchPreferences: async () => null });
    failing.setAccount("alice");
    failing.ensure();
    await flush();
    expect(failing.get()).toEqual({ hideAutomated: true, locale: null });
    expect(failing.confirmed()).toBe(false);
    failing.update({ locale: null });
    expect(failing.confirmed()).toBe(true);

    const reading = createContentPreferenceStore({ fetchPreferences: async () => ({ hideAutomated: true, locale: null }) });
    reading.setAccount("alice");
    reading.ensure();
    await flush();
    expect(reading.confirmed()).toBe(true);
    reading.setAccount("bob");
    expect(reading.confirmed()).toBe(false);
  });
});

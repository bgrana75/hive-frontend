import { afterEach, describe, expect, it, vi } from "vitest";

import { beginNavigation, pendingNavigations, settleNavigations, subscribePendingNavigations } from "./pending-navigation";

afterEach(() => {
  settleNavigations();
  vi.useRealTimers();
});

describe("pending navigations", () => {
  it("lists hrefs from begin to end, in order, and tells subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePendingNavigations(listener);
    const endA = beginNavigation("/a");
    const endB = beginNavigation("/b");
    expect(pendingNavigations()).toEqual(["/a", "/b"]);
    endA();
    endA();
    expect(pendingNavigations()).toEqual(["/b"]);
    endB();
    expect(pendingNavigations()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it("keeps the same snapshot until something changes (useSyncExternalStore)", () => {
    beginNavigation("/a");
    expect(pendingNavigations()).toBe(pendingNavigations());
  });

  it("ends one press of the same href without dropping another", () => {
    const first = beginNavigation("/a");
    beginNavigation("/a");
    first();
    expect(pendingNavigations()).toEqual(["/a"]);
  });

  it("drops a navigation still pending after 15 s", () => {
    vi.useFakeTimers();
    beginNavigation("/slow");
    vi.advanceTimersByTime(14_999);
    expect(pendingNavigations()).toEqual(["/slow"]);
    vi.advanceTimersByTime(1);
    expect(pendingNavigations()).toEqual([]);
  });

  it("settles everything when the URL changes", () => {
    beginNavigation("/a");
    beginNavigation("/b");
    settleNavigations();
    expect(pendingNavigations()).toEqual([]);
  });
});

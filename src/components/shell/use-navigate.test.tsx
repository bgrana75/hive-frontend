// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pendingNavigations, settleNavigations } from "@/lib/pending-navigation";

import { useNavigate } from "./use-navigate";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  settleNavigations();
  router.push.mockReset();
  router.replace.mockReset();
});

describe("useNavigate", () => {
  it("pushes in a transition, runs the optimistic update, and reports the href to the shell", () => {
    const optimistic = vi.fn();
    const { result } = renderHook(() => useNavigate());
    act(() => result.current.navigate("/snaps?app=waves", { scroll: false, optimistic }));
    expect(optimistic).toHaveBeenCalledOnce();
    expect(router.push).toHaveBeenCalledWith("/snaps?app=waves", { scroll: false });
    // The stand-in router resolves at once, so the transition settles and the entry ends with it.
    expect(pendingNavigations()).toEqual([]);
  });

  it("replaces the history entry when asked", () => {
    const { result } = renderHook(() => useNavigate());
    act(() => result.current.navigate("/settings", { replace: true }));
    expect(router.replace).toHaveBeenCalledWith("/settings", { scroll: true });
    expect(router.push).not.toHaveBeenCalled();
  });

  it("reports the href before the router is called, so the bar and skeleton show at once", () => {
    const seen: string[][] = [];
    router.push.mockImplementation(() => seen.push([...pendingNavigations()]));
    const { result } = renderHook(() => useNavigate());
    act(() => result.current.navigate("/c/hive-1"));
    expect(seen).toEqual([["/c/hive-1"]]);
  });
});

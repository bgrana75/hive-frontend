// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FreshKnown, FreshList } from "@/domain/feed/fresh";
import { renderWithIntl } from "@/test/render";

import { currentFreshList } from "./fresh-registry";
import { FreshPill } from "./fresh-pill";
import { FRESH } from "./fresh-rules";
import { useFreshList } from "./use-fresh-list";

/** The "New posts" mechanism: when it asks, what it shows, and that nothing changes until the press. */

const LIST: FreshList = { kind: "posts", sort: "new", scope: { kind: "all" } };
const KNOWN: FreshKnown = { keys: new Set(["5", "4"]), first: "5", asOf: "2026-12-26T10:00:00.000Z" };

let visibility: DocumentVisibilityState = "visible";
let answer: { items: { key: string; at: string }[]; page?: unknown } = { items: [] };
const fetchMock = vi.fn();

function Feed({ onFresh = vi.fn() }: { onFresh?: (page: unknown) => void }) {
  const { fresh, loading, showFresh } = useFreshList<unknown>({ list: LIST, known: KNOWN, onFresh, errorMessage: "failed" });
  return <FreshPill fresh={fresh} kind="posts" loading={loading} onPress={() => void showFresh()} />;
}

const bodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string) as { page: boolean });

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  visibility = "visible";
  answer = { items: [] };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { page: boolean };
    return { ok: true, json: async () => (body.page ? { ...answer, page: answer.page ?? { posts: [] } } : { items: answer.items }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("useFreshList", () => {
  it("asks only after a while on the list, keys only, and shows the pill when something is newer", async () => {
    answer = { items: [{ key: "7", at: "t" }, { key: "6", at: "t" }, { key: "5", at: "t" }] };
    renderWithIntl(<Feed />);
    await advance(FRESH.firstAfterMs - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    await advance(1);
    expect(bodies()).toEqual([{ list: LIST, page: false }]);
    await advance(0);
    expect(screen.getByRole("button", { name: "2 new posts" })).toBeTruthy();
  });

  it("nothing newer: no pill, and no further check until the reader scrolls", async () => {
    answer = { items: [{ key: "5", at: "t" }] };
    renderWithIntl(<Feed />);
    await advance(FRESH.firstAfterMs);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(FRESH.everyMs * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    await advance(FRESH.everyMs);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("no timer while the tab is hidden; coming back checks at once", async () => {
    renderWithIntl(<Feed />);
    setVisibility("hidden");
    await advance(FRESH.firstAfterMs * 5);
    expect(fetchMock).not.toHaveBeenCalled();
    setVisibility("visible");
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // A second return right away does not ask again.
    setVisibility("hidden");
    setVisibility("visible");
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("the press reads the whole first page, shows it in place and goes to the top", async () => {
    answer = { items: [{ key: "8", at: "t" }, { key: "5", at: "t" }], page: { posts: ["fresh"] } };
    const onFresh = vi.fn();
    renderWithIntl(<Feed onFresh={onFresh} />);
    await advance(FRESH.firstAfterMs);
    expect(onFresh).not.toHaveBeenCalled();
    vi.useRealTimers();
    await userEvent.click(await screen.findByRole("button", { name: "1 new post" }));
    expect(bodies().at(-1)).toEqual({ list: LIST, page: true });
    expect(onFresh).toHaveBeenCalledWith({ posts: ["fresh"] });
    expect(window.scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("leaving the page cancels a check on its way and unregisters the list", async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise(() => {});
    });
    const { unmount } = renderWithIntl(<Feed />);
    expect(currentFreshList()).not.toBeNull();
    await advance(FRESH.firstAfterMs);
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(currentFreshList()).toBeNull();
  });
});

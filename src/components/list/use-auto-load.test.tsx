// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { useState, useTransition } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoadMore } from "@/components/ui/load-more";
import { renderWithIntl } from "@/test/render";

import { restoreListScroll } from "./scroll-anchor";
import { AUTO_LOAD, type LoadOutcome } from "./use-auto-load";

// One IntersectionObserver at a time is enough here: the list has one end.
let observed: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
class FakeObserver {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    observed = callback;
  }
  observe() {}
  disconnect() {
    observed = null;
  }
}
class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

/** Where the end of the list is: within reach (top of the screen) or far below. */
let endTop = 0;
async function endInView(inView: boolean) {
  endTop = inView ? 0 : 100_000;
  await act(async () => observed?.([{ isIntersecting: inView }]));
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

/** A list of `pages` pages whose next page answers `load()`; it ends after `last` pages. */
function List({ load, last = 99 }: { load: () => Promise<LoadOutcome>; last?: number }) {
  const [pages, setPages] = useState(1);
  const [loading, start] = useTransition();
  const onLoadMore = () =>
    new Promise<LoadOutcome>((resolve) => {
      start(async () => {
        const outcome = await load();
        if (outcome === "loaded") setPages((count) => count + 1);
        resolve(outcome);
      });
    });
  return (
    <>
      <p data-testid="pages">{pages}</p>
      <LoadMore onLoadMore={onLoadMore} loading={loading} done={pages >= last} />
    </>
  );
}

const pages = () => Number(screen.getByTestId("pages").textContent);
const button = () => screen.getByRole("button");
const buttonShown = () => !button().parentElement?.className.includes("sr-only");

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: endTop, bottom: endTop + 56, left: 0, right: 0, width: 0, height: 56, x: 0, y: endTop, toJSON: () => ({}) }));
  endTop = 100_000;
  setVisibility("visible");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LoadMore loading by itself", () => {
  it("loads the next page as the end comes within reach, one read at a time, the button kept for keyboards", async () => {
    let finish: (outcome: LoadOutcome) => void = () => {};
    const load = vi.fn(() => new Promise<LoadOutcome>((resolve) => (finish = resolve)));
    renderWithIntl(<List load={load} />);
    expect(buttonShown()).toBe(false);
    expect(button().textContent).toMatch(/load more/i);
    await endInView(true);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(buttonShown()).toBe(true); // the loading state shows
    await endInView(false);
    await act(async () => finish("loaded"));
    expect(pages()).toBe(2);
    expect(load).toHaveBeenCalledTimes(1);
    expect(buttonShown()).toBe(false);
  });

  it("goes on through short pages while the end stays in reach, at most maxInARow, then shows the button", async () => {
    const load = vi.fn(async (): Promise<LoadOutcome> => "loaded");
    renderWithIntl(<List load={load} />);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(AUTO_LOAD.maxInARow);
    expect(pages()).toBe(1 + AUTO_LOAD.maxInARow);
    expect(buttonShown()).toBe(true);
    // Away from the end and back: a new run.
    await endInView(false);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(AUTO_LOAD.maxInARow * 2);
  });

  it("stops on a failed read until the button (Try again) is pressed", async () => {
    const load = vi.fn(async (): Promise<LoadOutcome> => "failed");
    renderWithIntl(<List load={load} />);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(buttonShown()).toBe(true);
    expect(button().textContent).toMatch(/try again/i);
    await endInView(false);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
    load.mockResolvedValueOnce("loaded");
    await endInView(false); // the reader looks at the button, not past it
    await act(async () => button().click());
    expect(load).toHaveBeenCalledTimes(2);
    expect(pages()).toBe(2);
  });

  it("stops on a rate limit and never retries by itself", async () => {
    const load = vi.fn(async (): Promise<LoadOutcome> => "rate-limited");
    renderWithIntl(<List load={load} />);
    await endInView(true);
    await endInView(false);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(buttonShown()).toBe(true);
  });

  it("does nothing while the tab is hidden, and goes on when it is shown again", async () => {
    const load = vi.fn(async (): Promise<LoadOutcome> => "loaded");
    renderWithIntl(<List load={load} last={2} />);
    setVisibility("hidden");
    await endInView(true);
    expect(load).not.toHaveBeenCalled();
    await act(async () => setVisibility("visible"));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("stops at the end of the list: the end note, no more reads", async () => {
    const load = vi.fn(async (): Promise<LoadOutcome> => "loaded");
    renderWithIntl(<List load={load} last={2} />);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/all caught up/i)).toBeTruthy();
    await endInView(false);
    await endInView(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("waits while a restored list is put back in place, then goes on", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const load = vi.fn(async (): Promise<LoadOutcome> => "loaded");
    renderWithIntl(<List load={load} last={2} />);
    const stop = restoreListScroll({ y: 0, anchor: null });
    await endInView(true);
    expect(load).not.toHaveBeenCalled();
    await act(async () => stop());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("without IntersectionObserver: the button, which still loads", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("IntersectionObserver", undefined);
    const load = vi.fn(async (): Promise<LoadOutcome> => "loaded");
    renderWithIntl(<List load={load} />);
    expect(buttonShown()).toBe(true);
    await act(async () => button().click());
    expect(load).toHaveBeenCalledTimes(1);
  });
});

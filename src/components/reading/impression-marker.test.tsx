// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IMPRESSION, type FeedSource } from "@/domain/reading/reading";

import { FeedSourceProvider } from "./feed-source";
import { ImpressionMarker } from "./impression-marker";

const push = vi.hoisted(() => vi.fn());
vi.mock("./reading-client", () => ({ readingQueue: () => ({ push }), useReadingAccount: () => "alice" }));

let observed: ((entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void)[] = [];
class FakeObserver {
  constructor(callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {
    observed.push(callback);
  }
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  vi.useFakeTimers();
  observed = [];
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  push.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Shows the card for long enough to count, as a list coming back would. */
function showCard(source?: FeedSource) {
  const card = (
    <div>
      <ImpressionMarker author="erikah" permlink="p-1" />
    </div>
  );
  const view = render(source ? <FeedSourceProvider source={source}>{card}</FeedSourceProvider> : card);
  act(() => {
    observed.at(-1)?.([{ isIntersecting: true, intersectionRatio: 1 }]);
    vi.advanceTimersByTime(IMPRESSION.minVisibleMs + 10);
  });
  return view;
}

describe("ImpressionMarker", () => {
  it("counts a card once per history entry, however often the list is shown again", () => {
    showCard().unmount();
    showCard().unmount();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith({ kind: "impression", author: "erikah", permlink: "p-1", source: "other" });
  });

  it("counts it again on a new visit (a new history entry)", () => {
    showCard().unmount();
    window.history.pushState(null, "", "/?visit=2");
    showCard().unmount();
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("names the list it is shown in (the nearest FeedSourceProvider), for the measurement report", () => {
    showCard("for-you").unmount();
    expect(push).toHaveBeenCalledWith({ kind: "impression", author: "erikah", permlink: "p-1", source: "for-you" });
  });
});

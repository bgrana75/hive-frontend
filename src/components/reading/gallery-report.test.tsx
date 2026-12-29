// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGalleryReport } from "./gallery-report";

const push = vi.hoisted(() => vi.fn());
const flush = vi.hoisted(() => vi.fn());
const account = vi.hoisted(() => ({ current: "alice" as string | null }));
vi.mock("./reading-client", () => ({ readingQueue: () => ({ push, flush }), useReadingAccount: () => account.current }));

let observed: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
class FakeObserver {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    observed.push(callback);
  }
  observe() {}
  disconnect() {}
}

const handle: { reached: (picture: number) => void } = { reached: () => {} };
const reached = (picture: number) => handle.reached(picture);
function Card() {
  const { reached: onReached, element } = useGalleryReport("erikah", "p-1");
  useEffect(() => {
    handle.reached = onReached;
  }, [onReached]);
  return <div ref={element} />;
}

const leaveScreen = () => act(() => observed.at(-1)?.([{ isIntersecting: false }]));

beforeEach(() => {
  observed = [];
  account.current = "alice";
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  push.mockReset();
  flush.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("useGalleryReport", () => {
  it("sends one event at the furthest picture when the card leaves the screen, not one per move", () => {
    render(<Card />);
    reached(2);
    reached(3);
    reached(2);
    expect(push).not.toHaveBeenCalled();
    leaveScreen();
    expect(push).toHaveBeenCalledExactlyOnceWith({ kind: "gallery", author: "erikah", permlink: "p-1", picture: 3 });
    leaveScreen();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("reports again only when a later browsing goes further", () => {
    const view = render(<Card />);
    reached(3);
    leaveScreen();
    reached(2);
    leaveScreen();
    expect(push).toHaveBeenCalledTimes(1);
    reached(5);
    view.unmount();
    expect(push).toHaveBeenLastCalledWith({ kind: "gallery", author: "erikah", permlink: "p-1", picture: 5 });
  });

  it("sends at once with the page going away", () => {
    render(<Card />);
    reached(4);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(push).toHaveBeenCalledWith({ kind: "gallery", author: "erikah", permlink: "p-1", picture: 4 });
    expect(flush).toHaveBeenCalledWith(true);
  });

  it("never reports the first picture alone, nor anything for a logged-out reader", () => {
    const view = render(<Card />);
    reached(1);
    view.unmount();
    account.current = null;
    const loggedOut = render(<Card />);
    reached(4);
    loggedOut.unmount();
    expect(push).not.toHaveBeenCalled();
  });
});

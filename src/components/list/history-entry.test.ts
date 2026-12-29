// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { keepScrollFor, placeNewPage, startsAtTop, type RouteChange } from "./history-entry";

const change = (overrides: Partial<RouteChange> = {}): RouteChange => ({
  from: "/",
  to: "/@alice/a-post",
  hash: "",
  traversal: false,
  keepScroll: false,
  ...overrides,
});

describe("startsAtTop: a new page opens at its top", () => {
  it("a link to another page starts at the top", () => {
    expect(startsAtTop(change())).toBe(true);
  });

  it("back / forward does not (the browser or the remembered list puts the reader back)", () => {
    expect(startsAtTop(change({ traversal: true }))).toBe(false);
  });

  it("the first page of the document, the same page, a #jump and a link that keeps the scroll do not", () => {
    expect(startsAtTop(change({ from: null }))).toBe(false);
    expect(startsAtTop(change({ from: "/@alice/a-post" }))).toBe(false);
    expect(startsAtTop(change({ hash: "#comments" }))).toBe(false);
    expect(startsAtTop(change({ keepScroll: true }))).toBe(false);
  });
});

describe("placeNewPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  function at(path: string, scrollY: number) {
    window.history.pushState(null, "", path);
    Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
  }

  it("puts a page reached by a link at the top, whatever offset the page before left", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    at("/", 0);
    placeNewPage();
    at("/@alice/a-post", 7939);
    placeNewPage();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it("leaves a tab that keeps the scroll, and a traversal, where they are", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    at("/@alice", 0);
    placeNewPage();
    keepScrollFor("/@alice/snaps");
    at("/@alice/snaps", 400);
    placeNewPage();
    window.dispatchEvent(new PopStateEvent("popstate"));
    at("/@alice", 400);
    placeNewPage();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { readListScroll } from "./scroll-anchor";

/** A main with cards at the given tops (each 300 px tall), as the window shows them now. */
function cards(tops: number[]) {
  const main = document.createElement("main");
  for (const top of tops) {
    const card = document.createElement("article");
    card.innerHTML = "<a href='#'>open</a>";
    card.getBoundingClientRect = () => ({ top, bottom: top + 300, left: 0, right: 0, width: 0, height: 300, x: 0, y: top, toJSON: () => ({}) });
    main.append(card);
  }
  document.body.append(main);
  return [...main.querySelectorAll("article")];
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("readListScroll", () => {
  it("anchors on the card at the top of the screen", () => {
    cards([-700, -400, -100, 200, 500]);
    expect(readListScroll().anchor).toEqual({ index: 2, offset: -100 });
  });

  it("anchors on the card the reader pressed when it is on screen", () => {
    const list = cards([-700, -400, -100, 200, 500]);
    expect(readListScroll(list[4].querySelector("a")).anchor).toEqual({ index: 4, offset: 500 });
  });

  it("falls back to the top card when the pressed element is off screen or outside the list", () => {
    const list = cards([-700, -400, -100, 200, 500]);
    expect(readListScroll(list[0].querySelector("a")).anchor).toEqual({ index: 2, offset: -100 });
    expect(readListScroll(document.body).anchor).toEqual({ index: 2, offset: -100 });
  });
});

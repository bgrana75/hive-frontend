import { describe, expect, it } from "vitest";

import { DOUBLE_TAP, isTap, isTapPointer, pictureClickRoute, pictureTap, registerTap, type TapPoint } from "./double-tap";

const at = (t: number, x = 100, y = 100): TapPoint => ({ x, y, t });

describe("isTap", () => {
  it("a short press that barely moves", () => {
    expect(isTap(at(0), at(120, 104, 98))).toBe(true);
  });

  it("not a scroll or a drag, nor a long press (text selection)", () => {
    expect(isTap(at(0), at(120, 100, 100 + DOUBLE_TAP.maxMovePx + 1))).toBe(false);
    expect(isTap(at(0), at(DOUBLE_TAP.maxPressMs + 1))).toBe(false);
  });
});

describe("registerTap", () => {
  it("two taps close in time and place are a double tap", () => {
    const first = registerTap(null, at(0));
    expect(first.double).toBe(false);
    expect(registerTap(first.previous, at(250, 110, 95)).double).toBe(true);
  });

  it("a single tap is never a double one, and is not held back (it is answered at once as single)", () => {
    expect(registerTap(null, at(0))).toEqual({ previous: at(0), double: false });
  });

  it("too slow or too far apart: the second tap starts over", () => {
    const first = registerTap(null, at(0)).previous;
    expect(registerTap(first, at(DOUBLE_TAP.maxGapMs + 1)).double).toBe(false);
    expect(registerTap(first, at(200, 100 + DOUBLE_TAP.maxDistancePx + 1)).double).toBe(false);
  });

  it("a triple tap is one double tap, then a fresh first tap", () => {
    let state = registerTap(null, at(0));
    state = registerTap(state.previous, at(200));
    expect(state.double).toBe(true);
    state = registerTap(state.previous, at(400));
    expect(state.double).toBe(false);
  });
});

describe("a picture that opens its post", () => {
  it("a mouse click is the link's (at once, new tabs as a link); a finger or a pen is held for the recogniser", () => {
    expect(pictureClickRoute("mouse")).toBe("link");
    expect(pictureClickRoute(null)).toBe("link");
    expect(pictureClickRoute("touch")).toBe("held");
    expect(pictureClickRoute("pen")).toBe("held");
    expect(isTapPointer("pen")).toBe(true);
    expect(isTapPointer("mouse")).toBe(false);
  });

  it("a single tap opens after the window; the second tap of a double likes instead", () => {
    const first = pictureTap(null, at(0));
    expect(first.action).toBe("open-after-window");
    const second = pictureTap(first.previous, at(DOUBLE_TAP.maxGapMs - 50, 110, 104));
    expect(second.action).toBe("like");
    expect(second.previous).toBeNull();
    // Too late for a double: a new single tap.
    expect(pictureTap(first.previous, at(DOUBLE_TAP.maxGapMs + 1)).action).toBe("open-after-window");
  });

  it("keeps the platforms' window of 300 ms", () => {
    expect(DOUBLE_TAP.maxGapMs).toBe(300);
  });
});

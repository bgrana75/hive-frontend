/**
 * The double-tap recogniser (pure: times in ms, points in px). A tap is a short press that barely
 * moves (not a scroll, not a long press); two taps close in time and place are a double tap. The
 * first tap is never held back: whatever a single tap does happens at once, so a double tap is only
 * offered where a single tap does nothing or something harmless (docs/UI_DESIGN.md "Interactions").
 */
export const DOUBLE_TAP = {
  /** The second tap must come this soon after the first (the platforms' own window is about 300 ms). */
  maxGapMs: 300,
  /** And this close to it. */
  maxDistancePx: 32,
  /** A press that moves more than this is a scroll or a drag, not a tap. */
  maxMovePx: 10,
  /** A press held longer than this is a long press (text selection), not a tap. */
  maxPressMs: 350,
} as const;

export interface TapPoint {
  x: number;
  y: number;
  /** ms */
  t: number;
}

/** Was this press (finger down → up) a tap? */
export function isTap(down: TapPoint, up: TapPoint): boolean {
  return up.t - down.t <= DOUBLE_TAP.maxPressMs && Math.hypot(up.x - down.x, up.y - down.y) <= DOUBLE_TAP.maxMovePx;
}

/**
 * Feeds one tap to the recogniser. `previous`: the last unpaired tap (null for none). Returns the
 * new state and whether this tap completes a double tap (after which the next tap starts over, so a
 * triple tap is one double tap and a single).
 */
export function registerTap(previous: TapPoint | null, tap: TapPoint): { previous: TapPoint | null; double: boolean } {
  if (previous && tap.t - previous.t <= DOUBLE_TAP.maxGapMs && Math.hypot(tap.x - previous.x, tap.y - previous.y) <= DOUBLE_TAP.maxDistancePx) {
    return { previous: null, double: true };
  }
  return { previous: tap, double: false };
}

// ---------------------------------------------------------------------------------------------
// A picture that opens its post (a feed card's picture or gallery; owner, 2026-12-29): a single
// press opens the post, a double tap likes it.

/** Pointers whose presses go through the tap recogniser (a finger or a pen); the mouse clicks. */
export const isTapPointer = (pointerType: string | null | undefined): boolean => pointerType === "touch" || pointerType === "pen";

/**
 * Who handles a click on such a picture (a real link to the post): `link` — the browser and the
 * shared link, at once (a mouse: a plain click opens the post, a modified or middle click does what a
 * link does, a new tab); `held` — the click is cancelled and the tap recogniser decides (a finger or
 * a pen: `pictureTap`). An unknown pointer (a programmatic click) is a mouse.
 */
export const pictureClickRoute = (pointerType: string | null | undefined): "link" | "held" => (isTapPointer(pointerType) ? "held" : "link");

/**
 * Feeds one tap on such a picture to the recogniser: the second tap of a double tap likes (and the
 * open the first one scheduled is cancelled); any other tap opens the post once DOUBLE_TAP.maxGapMs
 * has passed without a second. A press that is not a tap (a swipe, a scroll, a long press) never
 * reaches this.
 */
export function pictureTap(previous: TapPoint | null, tap: TapPoint): { previous: TapPoint | null; action: "like" | "open-after-window" } {
  const result = registerTap(previous, tap);
  return { previous: result.previous, action: result.double ? "like" : "open-after-window" };
}

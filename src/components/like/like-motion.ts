/**
 * When the heart moves (docs/UI_DESIGN.md "Interactions"): pure, so the rule is tested apart from
 * the animation. The heart's shown state changes for four reasons, and only the reader's own press
 * moves it:
 * - the reader liked (a press on the heart, or a double tap): it pops, bursts, and the count rolls up;
 * - the reader took the like back: the count rolls down, no burst;
 * - the viewer's real state arrived from the server, or a failed like rolled back: nothing moves
 *   (the state just changes, quietly).
 * `taps` counts the reader's own presses on this item (the like store's `taps`): a change means the
 * new state is the press's optimistic one, so the motion plays at the press, not when the chain confirms.
 */

export interface LikeShown {
  liked: boolean;
  count: number;
  taps: number;
}

export interface LikeMotion {
  /** The heart pops and the ring and particles leave it. */
  burst: boolean;
  /** The count's changed digits slide in from below (up) or above (down). */
  roll: "up" | "down" | null;
}

export const NO_LIKE_MOTION: LikeMotion = { burst: false, roll: null };

export function likeMotion(before: LikeShown, after: LikeShown): LikeMotion {
  if (after.taps === before.taps) return NO_LIKE_MOTION;
  return {
    burst: !before.liked && after.liked,
    roll: after.count > before.count ? "up" : after.count < before.count ? "down" : null,
  };
}

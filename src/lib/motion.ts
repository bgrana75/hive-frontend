/**
 * THE motion module (docs/UI_DESIGN.md "Interactions"): every animation the app runs from script,
 * its duration, easing and keyframes, and the one reduced-motion rule for them. Animations are
 * played with the Web Animations API (`element.animate`), never a library, and move only transform
 * and opacity (the compositor's properties: no layout, no paint of the page around them).
 *
 * Why script and not CSS classes: a CSS animation starts again whenever its element is shown again,
 * and Next.js hides kept pages with `display: none` (React Activity), so a like burst or a card's
 * arrival would replay on going back. An animation played once from script finishes and is gone.
 * Motion the CSS owns (pressed states, the view cross-fade) has its tokens and its reduced-motion
 * rule in the MOTION section of `src/app/globals.css`.
 *
 * Reduced motion (`prefers-reduced-motion: reduce`): `play` does nothing, so every state change
 * still happens, without movement.
 */

/** A spring-like ease with a little overshoot (the heart's pop). */
const OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";
/** Quick out: fast start, soft landing (bursts, rolls, arrivals). */
const OUT = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export const MOTION = {
  /** The heart: scale with a little overshoot. */
  pop: { duration: 340, easing: OVERSHOOT },
  /** The vote badge's arrow and Save: the same pop, smaller (the like stays the star). */
  popSmall: { duration: 260, easing: OVERSHOOT },
  /** The ring and the particles leaving the heart. */
  burst: { duration: 420, easing: OUT },
  /** A count's changed digits sliding to the new number. */
  roll: { duration: 240, easing: OUT },
  /** Cards arriving: a fade and a short rise, staggered by `step`, never later than `maxDelay`. */
  arrive: { duration: 300, easing: OUT, step: 35, maxDelay: 200, rise: 8 },
  /** The large heart at a double tap's point: in, held, out. */
  bigHeart: { duration: 650, easing: OUT },
} as const;

type Frames = Keyframe[];

export const KEYFRAMES = {
  pop: [{ transform: "scale(1)" }, { transform: "scale(1.34)", offset: 0.38 }, { transform: "scale(0.92)", offset: 0.7 }, { transform: "scale(1)" }],
  popSmall: [{ transform: "scale(1)" }, { transform: "scale(1.18)", offset: 0.4 }, { transform: "scale(0.96)", offset: 0.72 }, { transform: "scale(1)" }],
  burstRing: [
    { transform: "scale(0.35)", opacity: 0.9 },
    { transform: "scale(1.25)", opacity: 0 },
  ],
  burstParticles: [
    { transform: "scale(0.45) rotate(0deg)", opacity: 1 },
    { transform: "scale(1.15) rotate(18deg)", opacity: 0, offset: 1 },
  ],
  rollUp: [
    { transform: "translateY(0.65em)", opacity: 0 },
    { transform: "translateY(0)", opacity: 1 },
  ],
  rollDown: [
    { transform: "translateY(-0.65em)", opacity: 0 },
    { transform: "translateY(0)", opacity: 1 },
  ],
  arrive: [
    { transform: `translateY(${MOTION.arrive.rise}px)`, opacity: 0 },
    { transform: "translateY(0)", opacity: 1 },
  ],
  bigHeart: [
    { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
    { transform: "translate(-50%, -50%) scale(1.12)", opacity: 1, offset: 0.28 },
    { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.62 },
    { transform: "translate(-50%, -64%) scale(0.9)", opacity: 0 },
  ],
} satisfies Record<string, Frames>;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** The reader asked for less motion (browser only; false on the server and where matchMedia is missing). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Plays `keyframes` on `element` once (nothing stays applied afterwards, unless `fill` says so). Does nothing under reduced
 * motion, without an element, or where the Web Animations API is missing (the state change shows
 * anyway). Returns the animation, or null when nothing plays.
 */
export function play(
  element: Element | null | undefined,
  keyframes: Keyframe[],
  timing: { duration: number; easing: string; delay?: number; pseudoElement?: string; fill?: FillMode },
): Animation | null {
  if (!element || typeof element.animate !== "function" || prefersReducedMotion()) return null;
  const { pseudoElement, fill = "backwards", ...rest } = timing;
  return element.animate(keyframes, { ...rest, fill, ...(pseudoElement ? { pseudoElement } : {}) });
}

/** The delay of the `index`-th card of an arriving batch: a short step each, capped (the whole stagger stays under `maxDelay`). */
export function arrivalDelay(index: number): number {
  return Math.min(Math.max(0, index) * MOTION.arrive.step, MOTION.arrive.maxDelay);
}

/**
 * Runs `update` (a change of the whole page's layout, such as the compact / card switch) as a
 * cross-fade: the browser's View Transition, timed by `--motion-fade` in globals.css. Where the API is
 * missing, or under reduced motion, the change simply happens.
 */
export function crossFade(update: () => void): void {
  const start = typeof document === "undefined" ? undefined : (document as Document & { startViewTransition?: (callback: () => void) => unknown }).startViewTransition;
  if (!start || prefersReducedMotion()) {
    update();
    return;
  }
  start.call(document, update);
}

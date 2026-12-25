/**
 * Turns wheel and trackpad events into steps of one short (ShortsFeed). A mouse wheel sends one event
 * per notch, a trackpad a stream of small ones followed by inertia: both should move exactly one short
 * per gesture, never skip several, never stop between two.
 *
 * A gesture is a run of events with gaps under `idleMs`. Its deltas add up until they pass
 * `thresholdPx`, which is one step; the rest of the gesture (inertia) is ignored, unless it lasts
 * longer than `repeatMs`, when a reader who keeps scrolling moves one more.
 */
export const WHEEL_STEP = {
  thresholdPx: 40,
  idleMs: 180,
  repeatMs: 700,
  /** One wheel "line" in pixels, for `deltaMode` 1 (Firefox on some systems). */
  linePx: 16,
} as const;

export type WheelStepState = { sum: number; lastAt: number; steppedAt: number | null };

export const WHEEL_STEP_START: WheelStepState = { sum: 0, lastAt: Number.NEGATIVE_INFINITY, steppedAt: null };

/** The next state and the step this event makes: -1 back, 1 forward, 0 none. */
export function wheelStep(state: WheelStepState, deltaPx: number, now: number): { state: WheelStepState; step: -1 | 0 | 1 } {
  const fresh = now - state.lastAt > WHEEL_STEP.idleMs;
  const start = fresh ? { ...WHEEL_STEP_START, lastAt: now } : { ...state, lastAt: now };
  if (start.steppedAt !== null && now - start.steppedAt < WHEEL_STEP.repeatMs) return { state: start, step: 0 };
  const sum = start.sum + deltaPx;
  if (Math.abs(sum) < WHEEL_STEP.thresholdPx) return { state: { ...start, sum }, step: 0 };
  return { state: { sum: 0, lastAt: now, steppedAt: now }, step: sum > 0 ? 1 : -1 };
}

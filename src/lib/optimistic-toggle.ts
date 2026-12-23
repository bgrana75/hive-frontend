/**
 * An on/off state changed optimistically (following someone, being in a community): pure, so the
 * transitions are tested without a browser.
 *
 * - `known` is what the server said (null: not loaded or unknown, shown as off; turning it on is
 *   then harmless, as follow and subscribe are idempotent on chain).
 * - A press shows the new value at once and is "sending" until confirmed or rolled back.
 */
export interface ToggleState {
  known: boolean | null;
  wish: boolean | null;
  phase: "idle" | "sending";
}

export const newToggle = (): ToggleState => ({ known: null, wish: null, phase: "idle" });

/** What the button shows. */
export const shownToggle = (state: ToggleState): boolean => state.wish ?? state.known ?? false;

/** A press: the opposite of what is shown, sending. Ignored while sending. */
export function startToggle(state: ToggleState): ToggleState {
  if (state.phase === "sending") return state;
  return { ...state, wish: !shownToggle(state), phase: "sending" };
}

export function confirmToggle(state: ToggleState): ToggleState {
  if (state.phase !== "sending") return state;
  return { known: state.wish, wish: null, phase: "idle" };
}

export function rollBackToggle(state: ToggleState): ToggleState {
  if (state.phase !== "sending") return state;
  return { ...state, wish: null, phase: "idle" };
}

/** The server's value arrived (undefined: not part of the answer). Ignored while sending. */
export function applyKnownToggle(state: ToggleState, known: boolean | null | undefined): ToggleState {
  if (state.phase === "sending" || known === undefined) return state;
  return { ...state, known };
}

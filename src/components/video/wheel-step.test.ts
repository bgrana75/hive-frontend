import { describe, expect, it } from "vitest";

import { WHEEL_STEP, WHEEL_STEP_START, wheelStep, type WheelStepState } from "./wheel-step";

/** Runs events `[deltaPx, atMs]` and returns the steps made. */
function run(events: [number, number][]): number[] {
  let state: WheelStepState = WHEEL_STEP_START;
  const steps: number[] = [];
  for (const [delta, at] of events) {
    const next = wheelStep(state, delta, at);
    state = next.state;
    if (next.step !== 0) steps.push(next.step);
  }
  return steps;
}

describe("wheelStep", () => {
  it("moves one short per mouse-wheel notch, either way", () => {
    expect(run([[100, 0]])).toEqual([1]);
    expect(run([[-100, 0]])).toEqual([-1]);
    expect(run([[100, 0], [100, 400]])).toEqual([1, 1]);
  });

  it("adds a trackpad's small deltas up to one step and ignores its inertia", () => {
    const swipe: [number, number][] = Array.from({ length: 30 }, (_, i) => [8, i * 16]);
    expect(run(swipe)).toEqual([1]);
  });

  it("ignores a nudge under the threshold", () => {
    expect(run([[10, 0], [10, 16]])).toEqual([]);
  });

  it("starts a new gesture after a pause", () => {
    expect(run([[10, 0], [35, WHEEL_STEP.idleMs + 1]])).toEqual([]);
    expect(run([[60, 0], [60, 50], [60, 50 + WHEEL_STEP.idleMs + 1]])).toEqual([1, 1]);
  });

  it("steps again when a reader keeps scrolling past the repeat time", () => {
    const long: [number, number][] = Array.from({ length: 60 }, (_, i) => [20, i * 16]);
    expect(run(long)).toEqual([1, 1]);
  });
});

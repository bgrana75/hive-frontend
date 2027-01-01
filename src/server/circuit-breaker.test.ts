import { describe, expect, it } from "vitest";

import { createCircuitBreaker } from "./circuit-breaker";

function setup() {
  let time = 1_000;
  const breaker = createCircuitBreaker({
    failureThreshold: 3,
    cooldownMs: 10_000,
    now: () => time,
  });
  return { breaker, advance: (ms: number) => (time += ms) };
}

describe("createCircuitBreaker", () => {
  it("stays closed below the threshold", () => {
    const { breaker } = setup();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.state()).toBe("closed");
    expect(breaker.canRequest()).toBe(true);
  });

  it("opens after the threshold of consecutive failures", () => {
    const { breaker } = setup();
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    expect(breaker.state()).toBe("open");
    expect(breaker.canRequest()).toBe(false);
  });

  it("a success resets the failure count", () => {
    const { breaker } = setup();
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.state()).toBe("closed");
  });

  it("goes half-open after the cooldown, and a success closes it", () => {
    const { breaker, advance } = setup();
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    advance(9_999);
    expect(breaker.canRequest()).toBe(false);
    advance(1);
    expect(breaker.state()).toBe("half-open");
    expect(breaker.canRequest()).toBe(true);
    breaker.recordSuccess();
    expect(breaker.state()).toBe("closed");
  });

  it("one failure while half-open reopens it for a full cooldown", () => {
    const { breaker, advance } = setup();
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    advance(10_000);
    breaker.recordFailure();
    expect(breaker.state()).toBe("open");
    advance(9_999);
    expect(breaker.canRequest()).toBe(false);
    advance(1);
    expect(breaker.canRequest()).toBe(true);
  });

  it("trip() opens it at once", () => {
    const { breaker, advance } = setup();
    breaker.trip();
    expect(breaker.state()).toBe("open");
    advance(10_000);
    expect(breaker.state()).toBe("half-open");
  });
});

describe("createCircuitBreaker with one trial at a time (trialTimeoutMs)", () => {
  function trial() {
    let time = 0;
    const breaker = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 10_000, trialTimeoutMs: 3_000, now: () => time });
    breaker.trip();
    time += 10_000;
    return { breaker, advance: (ms: number) => (time += ms) };
  }

  it("lets one request through when half-open and refuses the rest until it has a verdict", () => {
    const { breaker } = trial();
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.canRequest()).toBe(false);
    expect(breaker.canRequest()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.state()).toBe("closed");
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.canRequest()).toBe(true);
  });

  it("a failed trial reopens it, and the next cooldown ends with a new single trial", () => {
    const { breaker, advance } = trial();
    expect(breaker.canRequest()).toBe(true);
    breaker.recordFailure();
    expect(breaker.state()).toBe("open");
    advance(10_000);
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.canRequest()).toBe(false);
  });

  it("a trial that never reports is replaced after trialTimeoutMs", () => {
    const { breaker, advance } = trial();
    expect(breaker.canRequest()).toBe(true);
    advance(2_999);
    expect(breaker.canRequest()).toBe(false);
    advance(1);
    expect(breaker.canRequest()).toBe(true);
  });
});

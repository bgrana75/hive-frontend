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

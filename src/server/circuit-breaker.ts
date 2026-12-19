import "server-only";

export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit. */
  failureThreshold: number;
  /** How long the circuit stays open before it lets a trial request through. */
  cooldownMs: number;
  /** Clock in milliseconds. Injected so tests need no timers. */
  now?: () => number;
}

export interface CircuitBreaker {
  /** False while the circuit is open: the caller should fail fast instead of calling out. */
  canRequest(): boolean;
  recordSuccess(): void;
  recordFailure(): void;
  /** Opens the circuit at once, whatever the failure count (e.g. the remote says it is at capacity). */
  trip(): void;
  state(): CircuitState;
}

/**
 * A consecutive-failure circuit breaker, shared by the server gateways.
 *
 * closed → `failureThreshold` failures in a row → open for `cooldownMs` → half-open: requests go
 * through again; the first success closes the circuit, the first failure reopens it for another
 * `cooldownMs`.
 */
export function createCircuitBreaker({
  failureThreshold,
  cooldownMs,
  now = Date.now,
}: CircuitBreakerOptions): CircuitBreaker {
  let failures = 0;
  let openUntil = 0;

  const open = () => {
    failures = Math.max(failures, failureThreshold);
    openUntil = now() + cooldownMs;
  };

  const state = (): CircuitState => {
    if (failures < failureThreshold) return "closed";
    return now() < openUntil ? "open" : "half-open";
  };

  return {
    canRequest: () => state() !== "open",
    recordSuccess: () => {
      failures = 0;
      openUntil = 0;
    },
    recordFailure: () => {
      // A failure while half-open reopens the circuit straight away.
      if (state() === "half-open") return open();
      failures += 1;
      if (failures >= failureThreshold) open();
    },
    trip: open,
    state,
  };
}

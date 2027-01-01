import "server-only";

export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit. */
  failureThreshold: number;
  /** How long the circuit stays open before it lets a trial request through. */
  cooldownMs: number;
  /** Clock in milliseconds. Injected so tests need no timers. */
  now?: () => number;
  /**
   * When set, half-open lets ONE trial request through at a time: the others are refused until the
   * trial records a success or a failure, or until this long has passed without either (a trial
   * that ended without a verdict). Unset: every request goes through while half-open.
   */
  trialTimeoutMs?: number;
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
 * through again (only one trial at a time with `trialTimeoutMs`); the first success closes the
 * circuit, the first failure reopens it for another `cooldownMs`.
 */
export function createCircuitBreaker({
  failureThreshold,
  cooldownMs,
  now = Date.now,
  trialTimeoutMs,
}: CircuitBreakerOptions): CircuitBreaker {
  let failures = 0;
  let openUntil = 0;
  /** When the current half-open trial was let through; 0 when none is out. */
  let trialAt = 0;

  const open = () => {
    failures = Math.max(failures, failureThreshold);
    openUntil = now() + cooldownMs;
    trialAt = 0;
  };

  const state = (): CircuitState => {
    if (failures < failureThreshold) return "closed";
    return now() < openUntil ? "open" : "half-open";
  };

  return {
    canRequest: () => {
      const current = state();
      if (current === "closed") return true;
      if (current === "open") return false;
      if (trialTimeoutMs === undefined) return true;
      if (trialAt !== 0 && now() - trialAt < trialTimeoutMs) return false;
      trialAt = now();
      return true;
    },
    recordSuccess: () => {
      failures = 0;
      openUntil = 0;
      trialAt = 0;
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

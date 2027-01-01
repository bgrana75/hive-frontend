/**
 * A rate limit and a rate meter in one: at most `perSecond` takes per second on average, with a
 * burst of at most `max(1, perSecond)` (a token bucket), and the number of takes in the last
 * `windowMs` for display. No timers; the clock is passed in.
 */
export interface RateWindow {
  /** Takes one unit and returns true, or returns false (and takes nothing) when the budget is spent. */
  take(): boolean;
  /** Gives back the last unit taken (a call that took it could not go ahead after all). */
  untake(): void;
  /** Takes per second over the last window (for /api/health). */
  perSecond(): number;
}

export function createRateWindow({ perSecond, windowMs = 10_000, now = Date.now }: { perSecond: number; windowMs?: number; now?: () => number }): RateWindow {
  const capacity = Math.max(1, perSecond);
  let tokens = capacity;
  let refilledAt = now();
  const recent: number[] = [];
  const trim = (at: number) => {
    while (recent.length > 0 && recent[0] <= at - windowMs) recent.shift();
  };
  return {
    take() {
      const at = now();
      tokens = Math.min(capacity, tokens + ((at - refilledAt) / 1000) * perSecond);
      refilledAt = at;
      if (tokens < 1) return false;
      tokens -= 1;
      trim(at);
      recent.push(at);
      return true;
    },
    untake() {
      tokens = Math.min(capacity, tokens + 1);
      recent.pop();
    },
    perSecond() {
      trim(now());
      return Math.round((recent.length / (windowMs / 1000)) * 10) / 10;
    },
  };
}

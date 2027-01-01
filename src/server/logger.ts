import "server-only";

/**
 * The one logger for server processes that run outside a request (the ingest job). One line per
 * event: ISO time, level, scope, message; errors go to stderr. Never pass secrets, connection
 * strings or content bodies.
 */
export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

export function createLogger(
  scope: string,
  { out = console.log, err = console.error }: { out?: (line: string) => void; err?: (line: string) => void } = {},
): Logger {
  const format = (level: string, message: string) =>
    `${new Date().toISOString()} ${level} [${scope}] ${message}`;
  return {
    info: (message) => out(format("info", message)),
    error: (message) => err(format("error", message)),
  };
}

export interface ThrottledLogger {
  /** Writes `message` unless a line with the same `key` was written less than the interval ago; then it is counted. */
  info(key: string, message: string): void;
  error(key: string, message: string): void;
}

/** Keys remembered at most; the oldest is dropped first (keys are read names and reasons, a few dozen). */
const THROTTLE_MAX_KEYS = 500;

/**
 * Repeated lines under one key (e.g. one read's fallback during an outage, thousands a minute)
 * become one line per `intervalMs`: the first is written, the next ones are counted, and the first
 * line after the interval says how many were left out. No timers.
 */
export function throttledLogger(log: Logger, { intervalMs = 60_000, now = Date.now }: { intervalMs?: number; now?: () => number } = {}): ThrottledLogger {
  const keys = new Map<string, { until: number; skipped: number }>();
  const write = (level: "info" | "error", key: string, message: string) => {
    const at = now();
    const entry = keys.get(key);
    if (entry && at < entry.until) {
      entry.skipped += 1;
      return;
    }
    const skipped = entry?.skipped ?? 0;
    keys.delete(key);
    keys.set(key, { until: at + intervalMs, skipped: 0 });
    while (keys.size > THROTTLE_MAX_KEYS) keys.delete(keys.keys().next().value as string);
    log[level](skipped > 0 ? `${message} (and ${skipped} more like it since the last line)` : message);
  };
  return { info: (key, message) => write("info", key, message), error: (key, message) => write("error", key, message) };
}

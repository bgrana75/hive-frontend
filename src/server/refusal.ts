import "server-only";

import { brandErrorClass } from "@/lib/branded-error";

import { HafsqlBusyError, HafsqlReservedError } from "./hafsql/errors";
import { HiveRpcError } from "./hive-rpc/client";
import { createLogger, throttledLogger, type Logger } from "./logger";
import { singleton } from "./singleton";

/**
 * Expected refusals: a gateway declined a read on purpose, nothing failed. HafSQL is reserved for
 * signed-in readers (`reserved`), or a call budget or pool is spent (`busy`: HafSQL's
 * queries-per-second budget or full queue, the Hive API's budgets and shares, "not tried"). They are
 * not errors of the page: an optional read that meets one returns its documented "not available now"
 * value through `refusable` (src/domain/source/source.data.ts), never throws into the render (where
 * Next.js logs every thrown error with its stack, thousands a minute under load).
 */
export type RefusalReason = "reserved" | "busy";

/**
 * A DAL function outside a cache tells its caller that a read was refused (the cached part returned
 * its refusal value). An expected refusal like the gateways' own: callers that can do without the
 * fact catch it (or let `refusable` do it one level up); it never reaches a page as an error.
 */
export class ReadRefusedError extends Error {
  readonly reason: RefusalReason;
  constructor(read: string, reason: RefusalReason) {
    super(`${read}: refused (${reason})`);
    this.name = "ReadRefusedError";
    this.reason = reason;
  }
}
brandErrorClass(ReadRefusedError, "ReadRefusedError");

/** Why `error` is an expected refusal, or null for any other error (those must surface). */
export function expectedRefusal(error: unknown): RefusalReason | null {
  if (error instanceof HafsqlReservedError) return "reserved";
  if (error instanceof HafsqlBusyError) return "busy";
  if (error instanceof HiveRpcError && error.kind === "busy") return "busy";
  if (error instanceof ReadRefusedError) return error.reason;
  return null;
}

/**
 * For a catch that answers "unavailable" (a Server Action, a route): writes `failed: <error name>`
 * unless the error is an expected refusal, which the refusal log already summarises per minute.
 */
export function logUnlessRefused(log: Pick<Logger, "error">, failed: string, error: unknown): void {
  if (expectedRefusal(error) === null) log.error(`${failed} failed: ${error instanceof Error ? error.name : "unknown"}`);
}

/** Refused optional reads since the process started, per read and reason, for /api/health. */
export interface RefusalStats {
  total: number;
  reads: Record<string, Partial<Record<RefusalReason, number>>>;
}

export interface RefusalLog {
  /** Counts one refusal of `read` and writes at most one summary line per read and reason per minute. */
  record(read: string, reason: RefusalReason): void;
  stats(): RefusalStats;
}

export function createRefusalLog({ log = createLogger("refused"), now = Date.now }: { log?: ReturnType<typeof createLogger>; now?: () => number } = {}): RefusalLog {
  const throttled = throttledLogger(log, { now });
  const reads = new Map<string, Partial<Record<RefusalReason, number>>>();
  let total = 0;
  return {
    record(read, reason) {
      total += 1;
      const counts = reads.get(read) ?? {};
      counts[reason] = (counts[reason] ?? 0) + 1;
      reads.set(read, counts);
      throttled.info(`${read}:${reason}`, `${read}: refused (${reason}), answered without it`);
    },
    stats: () => ({ total, reads: Object.fromEntries([...reads].map(([read, counts]) => [read, { ...counts }])) }),
  };
}

/** The process's refusal log (shared by the app and the proxy bundles). */
export const refusalLog: RefusalLog = singleton("refusal-log", () => createRefusalLog());

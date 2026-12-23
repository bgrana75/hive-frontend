import "server-only";

import { env } from "@/config/env";
import { hafsqlOutageOf, type HafsqlOutage } from "./errors";
import { createLogger, type Logger } from "@/server/logger";
import { perfTraceEnabled, tracePerf } from "@/server/perf-trace";
import { singleton } from "@/server/singleton";

/**
 * The ONE rule for reading Hive data when HafSQL cannot answer (docs/HAFSQL_NOTES.md §16): a read
 * declares its HafSQL reader (`primary`) and its Hive API reader (`fallback`), both mapping to the
 * same result. The primary runs first; only when HafSQL is unavailable does the fallback run:
 *
 * - the circuit breaker is open, HAFSQL_* is not set, the connection failed or the node is full,
 *   or the statement timed out (`hafsqlOutageOf`);
 * - or the primary did not answer within the read's budget (`FALLBACK_BUDGET_MS`): a slow node
 *   must not hold the page. The abandoned query ends at its own statement timeout.
 *
 * Any other primary error (bad SQL, a mapping bug, a validation error) is rethrown as it is: a
 * fallback must never hide wrong data. When the fallback fails too, the PRIMARY's error is thrown,
 * so callers keep their existing error and empty states.
 *
 * `isMiss` covers content published a moment ago: when HafSQL answers but does not have it yet
 * (it lags the chain by a few blocks), the fallback is asked too; its answer wins only when it
 * has the item.
 *
 * Gateways never cache (CLAUDE.md §3): the caller learns the `source` and gives a fallback result
 * a shorter cache life (`src/domain/source/source.data.ts`). Every fallback is logged and counted
 * for /api/health. HAFSQL_FORCE_FALLBACK skips the primary (local testing).
 */

export type FallbackReason = HafsqlOutage | "budget" | "forced" | "miss";

/** Where a result came from. */
export type ReadSource = "primary" | "fallback";

export interface Sourced<T> {
  value: T;
  source: ReadSource;
  /** Why the fallback answered; absent for the primary. */
  reason?: FallbackReason;
  /**
   * True only when the primary answered without the item (`isMiss`) AND the fallback was asked and
   * has nothing either: both sources agree it does not exist. What a 404 status needs
   * (src/domain/existence); absent when the fallback failed, or when only one source was read.
   */
  missConfirmed?: boolean;
}

/**
 * How long the primary may take before the fallback runs, per class of read. A HafSQL query is
 * three round trips of ~170 ms from our server (BEGIN + SET LOCAL, the query, COMMIT), so a warm
 * keyed read is ~0.5 s and a cold one up to ~1.2 s (docs/HAFSQL_NOTES.md §§2, 12b, 13); a Hive API
 * node answers a keyed call in 0.2–0.8 s. Each budget is roughly twice the slowest normal primary,
 * so the fallback runs only when HafSQL is clearly struggling, and primary plus fallback still fit
 * in the time a reader waits for that part of the page.
 */
export const FALLBACK_BUDGET_MS = {
  /** One or a few rows by a unique key (content by key, a profile, a community's extras, subscriptions). */
  lookup: 2_500,
  /** The viewer's own state: optional, so the buttons may wait least. */
  viewer: 2_000,
  /** A list by an indexed key (a follow list, voters, notifications). */
  list: 3_500,
  /** A comment tree with bodies (0.9–1.3 s warm for 1,000 replies). */
  thread: 4_000,
  /** Wallet history: 3–4 s is normal for accounts with millions of operations. */
  history: 6_000,
} as const;

export type FallbackBudget = keyof typeof FALLBACK_BUDGET_MS;

export interface FallbackRead<T> {
  /** Stable name of the read for logs and /api/health, e.g. "content.byKey". */
  name: string;
  budget: FallbackBudget;
  primary: () => Promise<T>;
  fallback: () => Promise<T>;
  /** True when the primary answered without the item, which the fallback may have (just published). */
  isMiss?: (value: T) => boolean;
}

/** Fallback counts since the process started, for /api/health. No account names, keys or errors. */
export interface FallbackStats {
  forced: boolean;
  total: number;
  /** ISO time of the latest fallback, or null. */
  lastAt: string | null;
  reads: Record<string, { count: number; lastAt: string; lastReason: FallbackReason }>;
}

export interface FallbackReader {
  read<T>(request: FallbackRead<T>): Promise<Sourced<T>>;
  stats(): FallbackStats;
}

export interface FallbackReaderDeps {
  forced: boolean;
  log: Logger;
  now?: () => number;
}

/** The budget ran out before the primary answered. Internal: never thrown to callers. */
class BudgetExceeded extends Error {}

const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");

export function createFallbackReader({ forced, log, now = Date.now }: FallbackReaderDeps): FallbackReader {
  let total = 0;
  let lastAt: string | null = null;
  const reads = new Map<string, { count: number; lastAt: string; lastReason: FallbackReason }>();

  const record = (name: string, reason: FallbackReason) => {
    const at = new Date(now()).toISOString();
    total += 1;
    lastAt = at;
    reads.set(name, { count: (reads.get(name)?.count ?? 0) + 1, lastAt: at, lastReason: reason });
  };

  /** The primary, or BudgetExceeded once its budget runs out. A late primary result or error is dropped. */
  async function withinBudget<T>(primary: () => Promise<T>, budgetMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const running = primary();
    running.catch(() => {});
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new BudgetExceeded()), budgetMs);
    });
    try {
      return await Promise.race([running, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function runFallback<T>(request: FallbackRead<T>, reason: FallbackReason, primaryError: unknown): Promise<Sourced<T>> {
    const started = now();
    try {
      const value = await request.fallback();
      record(request.name, reason);
      log.info(`${request.name}: HafSQL ${reason}, answered by the Hive API in ${now() - started} ms`);
      return { value, source: "fallback", reason };
    } catch (fallbackError) {
      log.error(`${request.name}: HafSQL ${reason} and the Hive API failed too (${errorName(fallbackError)})`);
      throw primaryError;
    }
  }

  return {
    async read<T>(request: FallbackRead<T>): Promise<Sourced<T>> {
      if (forced) return runFallback(request, "forced", new Error(`${request.name}: forced fallback failed`));
      let value: T;
      try {
        value = await withinBudget(request.primary, FALLBACK_BUDGET_MS[request.budget]);
      } catch (error) {
        const reason = error instanceof BudgetExceeded ? "budget" : hafsqlOutageOf(error);
        if (reason === null) throw error;
        return runFallback(request, reason, error instanceof BudgetExceeded ? new Error(`${request.name}: HafSQL did not answer in time`) : error);
      }
      if (!request.isMiss?.(value)) return { value, source: "primary" };
      // HafSQL answered without the item; the chain may have it already. The miss stands when the
      // Hive API has nothing better or fails (it is an extra, not a replacement here).
      try {
        const fresh = await request.fallback();
        if (request.isMiss(fresh)) return { value, source: "primary", missConfirmed: true };
        record(request.name, "miss");
        log.info(`${request.name}: not in HafSQL yet, answered by the Hive API`);
        return { value: fresh, source: "fallback", reason: "miss" };
      } catch (error) {
        log.info(`${request.name}: not in HafSQL yet, and the Hive API failed (${errorName(error)})`);
        return { value, source: "primary" };
      }
    },

    stats: () => ({ forced, total, lastAt, reads: Object.fromEntries(reads) }),
  };
}

/** The process's fallback reader. HAFSQL_FORCE_FALLBACK is read here and nowhere else. */
export const fallbackReader: FallbackReader = singleton("fallback-reader", () =>
  createFallbackReader({ forced: env.HAFSQL_FORCE_FALLBACK, log: createLogger("fallback") }),
);

/** Runs a read with its Hive API fallback (see the module comment). */
export async function readWithFallback<T>(request: FallbackRead<T>): Promise<Sourced<T>> {
  if (!perfTraceEnabled()) return fallbackReader.read(request);
  const startedAt = Date.now();
  const result = await fallbackReader.read(request);
  tracePerf("read", `${request.name} (${result.source})`, startedAt);
  return result;
}

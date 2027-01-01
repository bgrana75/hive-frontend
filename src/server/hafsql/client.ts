import "server-only";

import type { QueryResultRow } from "pg";

import { createRateWindow } from "@/lib/rate-window";
import { createCircuitBreaker, type CircuitBreaker } from "@/server/circuit-breaker";
import { detached } from "@/server/detached";
import { currentReadSignal } from "@/server/read-signal";
import type { RequestAccess } from "@/server/request-access";

import { HafsqlAbandonedError, HafsqlBusyError, HafsqlReservedError, HafsqlUnavailableError, isAtCapacity, isRetryable, isStatementTimeout } from "./errors";

/** The slice of a `pg` pool client this gateway uses. Lets tests drive it without a network. */
export interface HafsqlConnection {
  query(config: {
    text: string;
    values?: readonly unknown[];
    query_timeout?: number;
  }): Promise<{ rows: QueryResultRow[] }>;
  /** Pass the error to destroy a connection that may be broken instead of returning it to the pool. */
  release(error?: Error | boolean): void;
}

export interface HafsqlPool {
  connect(): Promise<HafsqlConnection>;
  end(): Promise<void>;
}

export interface QueryOptions {
  /** Server-side statement timeout for this query. Default 15 s. */
  timeoutMs?: number;
  /** Attempts on transient connection errors, including the first. Default 3. */
  maxAttempts?: number;
}

export interface HafsqlClient {
  /**
   * Runs one read-only, parameterised query and returns its rows. The row type is a claim the
   * caller makes about its own SQL; validate anything not produced by a typed column.
   */
  query<Row extends QueryResultRow>(
    sql: string,
    params?: readonly unknown[],
    options?: QueryOptions,
  ): Promise<Row[]>;
  /** Closes the pool. For scripts and tests; the app never needs it. */
  end(): Promise<void>;
  /** Queries holding or waiting for a connection now, and counts since start, for /api/health and tests. */
  stats(): HafsqlClientStats;
}

export interface HafsqlClientStats {
  /** Queries holding a pool connection or waiting for one. At most HAFSQL_POOL_SIZE + HAFSQL_MAX_WAITING. */
  inFlight: number;
  /** Refused without reaching the node, since the process started: every reason together. */
  refused: number;
  /**
   * Refused by reason: `reserved` an anonymous request (HAFSQL_SIGNED_IN_ONLY), `rate` the
   * queries-per-second budget, `busy` the pool and its queue were full.
   */
  refusedBy: { reserved: number; rate: number; busy: number };
  /** Given up because the caller stopped waiting (its read's budget ran out). */
  abandoned: number;
  /** Request-time queries started per second, over the last 10 s. */
  queriesPerSecond: number;
  /** The request-time budget (HAFSQL_MAX_QUERIES_PER_SECOND). */
  maxQueriesPerSecond: number;
}

export interface HafsqlClientDeps {
  /** Creates the pool on first use. Throws (e.g. `HafsqlConfigError`) if it cannot. */
  createPool: () => HafsqlPool;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  breaker?: CircuitBreaker;
  /** Connections the pool opens at most (the pool is created with the same number). */
  poolSize?: number;
  /** Queries that may wait for a connection once all are in use; the next one is refused (busy). */
  maxWaiting?: number;
  /**
   * The current request's access (src/server/request-access.ts): undefined outside an HTTP request
   * (jobs), which is not request-time traffic and is neither reserved nor rate-limited.
   */
  access?: () => RequestAccess | undefined;
  /** Whether that access may query HafSQL (`hafsqlAllowed`). */
  allowed?: (access: RequestAccess | undefined) => boolean;
  /** Request-time queries started per second at most; beyond, refused as busy. */
  maxQueriesPerSecond?: number;
}

/** The public node is shared and has few connection slots: our pool opens at most this many. */
export const HAFSQL_POOL_SIZE = 5;
/**
 * Queries that may wait for a pool connection when all are in use. A page load reads at most a few
 * things from HafSQL at once, so this is several pages' worth; beyond it a query is refused at once
 * (HafsqlBusyError) and a read with a fallback goes to the Hive API without waiting. Without this
 * bound the pool's own queue grows with the request rate whenever the node is slow.
 */
export const HAFSQL_MAX_WAITING = 10;
/** Default request-time queries per second (the process's is HAFSQL_MAX_QUERIES_PER_SECOND). */
export const HAFSQL_MAX_QUERIES_PER_SECOND = 4;

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_ATTEMPTS = 3;
/** Backoff before attempt n+1 is n × this. */
export const RETRY_BACKOFF_MS = 500;
/**
 * Client-side read timeout: the backstop over the server timeout for the query, and the only
 * timeout for BEGIN / COMMIT / ROLLBACK. It catches a connection that stops answering.
 */
const CLIENT_TIMEOUT_MARGIN_MS = 5_000;

export const BREAKER_FAILURE_THRESHOLD = 5;
export const BREAKER_COOLDOWN_MS = 60_000;
/** After the cooldown one trial query runs at a time; a trial without a verdict is replaced after this. */
export const BREAKER_TRIAL_TIMEOUT_MS = DEFAULT_TIMEOUT_MS + CLIENT_TIMEOUT_MARGIN_MS + 5_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const toError = (value: unknown) => (value instanceof Error ? value : new Error(String(value)));

/**
 * The HafSQL client: retry on transient errors, circuit breaker, per-query statement timeout, and
 * bounds for when the node is slow or down (docs/HAFSQL_NOTES.md §16 "Outage bounds"):
 *
 * - at most `poolSize + maxWaiting` queries hold or wait for a connection; the next is refused at
 *   once (HafsqlBusyError);
 * - a query run under a read signal (src/server/read-signal.ts) whose caller stopped waiting is not
 *   retried, stops waiting for a connection (one that arrives later goes straight back to the pool),
 *   and counts as a failure for the breaker when it was already running; a statement timeout counts
 *   too. A running statement is left to its own statement timeout: cancelling it would cost the
 *   shared node a new connection;
 * - after the cooldown the breaker lets one trial query through at a time.
 *
 * The timeout is set with `SET LOCAL` inside a read-only transaction, in the same round trip as
 * `BEGIN`, so a query costs three round trips (BEGIN + SET LOCAL, the query, COMMIT), of which
 * the caller waits for two: the rows are returned before the COMMIT's answer.
 * A plain `SET statement_timeout` does not work on the public node: it sits behind a
 * transaction-mode pooler, so the next statement can run on a different backend that never saw
 * the `SET` (observed 2026-12-19). A startup parameter is rejected by that pooler outright.
 */
export function createHafsqlClient({
  createPool,
  now = Date.now,
  sleep = defaultSleep,
  breaker = createCircuitBreaker({
    failureThreshold: BREAKER_FAILURE_THRESHOLD,
    cooldownMs: BREAKER_COOLDOWN_MS,
    trialTimeoutMs: BREAKER_TRIAL_TIMEOUT_MS,
    now,
  }),
  poolSize = HAFSQL_POOL_SIZE,
  maxWaiting = HAFSQL_MAX_WAITING,
  access = () => undefined,
  allowed = () => true,
  maxQueriesPerSecond = HAFSQL_MAX_QUERIES_PER_SECOND,
}: HafsqlClientDeps): HafsqlClient {
  let pool: HafsqlPool | undefined;
  const getPool = () => (pool ??= createPool());
  const counts = { inFlight: 0, abandoned: 0, refusedBy: { reserved: 0, rate: 0, busy: 0 } };
  const rate = createRateWindow({ perSecond: maxQueriesPerSecond, now });
  const refuse = (reason: keyof typeof counts.refusedBy, error: Error): never => {
    counts.refusedBy[reason] += 1;
    throw error;
  };

  /**
   * A pool connection, counted in `inFlight` until `done` runs. Refused when the pool and its queue
   * are full; given up when `signal` aborts first (a connection that arrives later is released).
   */
  async function acquire(signal: AbortSignal | undefined): Promise<{ connection: HafsqlConnection; done: () => void }> {
    if (counts.inFlight >= poolSize + maxWaiting) refuse("busy", new HafsqlBusyError("queue"));
    counts.inFlight += 1;
    let counted = true;
    const done = () => {
      if (counted) counts.inFlight -= 1;
      counted = false;
    };
    // Outside the request's context: a new connection's socket and the pool's timers would keep
    // this request in memory for as long as the connection lives (src/server/detached.ts).
    const connecting = detached(() => getPool().connect());
    if (!signal) {
      try {
        return { connection: await connecting, done };
      } catch (error) {
        done();
        throw error;
      }
    }
    let onAbort: () => void = () => {};
    const abandoned = new Promise<never>((_, reject) => {
      onAbort = () => reject(new HafsqlAbandonedError());
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return { connection: await Promise.race([connecting, abandoned]), done };
    } catch (error) {
      if (error instanceof HafsqlAbandonedError) {
        counts.abandoned += 1;
        // The pool still owes us this connection (or an error): hand it straight back. A failed
        // connect still counts for the breaker, so a node that is down opens it.
        connecting.then(
          (connection) => {
            detached(() => connection.release());
            done();
          },
          (error: unknown) => {
            if (isRetryable(error)) breaker.recordFailure();
            done();
          },
        );
      } else {
        done();
      }
      throw error;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  /** `missed`: set when the caller stopped waiting while the node ran the query (already counted as a failure). */
  async function runOnce(sql: string, params: readonly unknown[], timeoutMs: number, signal: AbortSignal | undefined, attempt: { missed: boolean }) {
    const { connection: pooled, done } = await acquire(signal);
    // Statements and the release run outside the request's context too: the query's timer and the
    // pool's idle timer for this connection would otherwise hold the request (src/server/detached.ts).
    const connection: HafsqlConnection = {
      query: (config) => detached(() => pooled.query(config)),
      release: (error) => {
        detached(() => pooled.release(error));
        done();
      },
    };
    const control = (text: string) =>
      connection.query({ text, query_timeout: CLIENT_TIMEOUT_MARGIN_MS });
    // The caller stopped waiting while the node was working on it: the node missed the budget.
    const onAbort = () => {
      attempt.missed = true;
      breaker.recordFailure();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    let rows: QueryResultRow[];
    try {
      await control(`BEGIN READ ONLY; SET LOCAL statement_timeout = ${timeoutMs}`);
      const result = await connection.query({
        text: sql,
        values: params,
        query_timeout: timeoutMs + CLIENT_TIMEOUT_MARGIN_MS,
      });
      rows = result.rows;
    } catch (error) {
      if (isRetryable(error) || isAtCapacity(error)) {
        // The connection itself is suspect: destroy it rather than send it more statements.
        connection.release(toError(error));
      } else {
        // A query error (bad SQL, statement timeout): the connection is fine, end the transaction.
        await control("ROLLBACK").then(
          () => connection.release(),
          (rollbackError: unknown) => connection.release(toError(rollbackError)),
        );
      }
      throw error;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    // The rows are final already, so the caller does not wait for COMMIT (one round trip, ~165 ms
    // from our server): the connection goes back to the pool once it has ended the transaction,
    // and a failed COMMIT only destroys the connection. Read-only, so there is nothing to lose.
    void control("COMMIT").then(
      () => connection.release(),
      (commitError: unknown) => connection.release(toError(commitError)),
    );
    return rows;
  }

  return {
    async query<Row extends QueryResultRow>(
      sql: string,
      params: readonly unknown[] = [],
      { timeoutMs = DEFAULT_TIMEOUT_MS, maxAttempts = DEFAULT_MAX_ATTEMPTS }: QueryOptions = {},
    ): Promise<Row[]> {
      if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
        throw new RangeError(`timeoutMs must be a positive integer, got ${timeoutMs}`);
      }
      // The sharing rules first (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL"): nothing reaches the node for
      // a request that may not use it.
      const request = access();
      if (!allowed(request)) refuse("reserved", new HafsqlReservedError());
      // Configuration problems surface here, before the breaker: they are not outages.
      getPool();
      const signal = currentReadSignal();

      let lastError: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (signal?.aborted) {
          counts.abandoned += 1;
          throw new HafsqlAbandonedError();
        }
        if (!breaker.canRequest()) throw new HafsqlUnavailableError();
        // Every attempt of a request-time query spends the budget; a job's do not.
        if (request !== undefined && !rate.take()) refuse("rate", new HafsqlBusyError("rate"));
        const outcome = { missed: false };
        try {
          const rows = await runOnce(sql, params, timeoutMs, signal, outcome);
          breaker.recordSuccess();
          return rows as Row[];
        } catch (error) {
          lastError = error;
          if (error instanceof HafsqlBusyError || error instanceof HafsqlAbandonedError) throw error;
          if (isAtCapacity(error)) {
            breaker.trip();
            throw error;
          }
          if (isStatementTimeout(error)) {
            // The node is up but too slow for this query: not retried (more load), but a failure.
            if (!outcome.missed) breaker.recordFailure();
            throw error;
          }
          if (!isRetryable(error)) {
            // The node answered (bad SQL, a type error): it is up.
            breaker.recordSuccess();
            throw error;
          }
          if (!outcome.missed) breaker.recordFailure();
          if (attempt < maxAttempts) await sleep(attempt * RETRY_BACKOFF_MS);
        }
      }
      throw lastError;
    },

    stats: () => {
      const { reserved, rate: overRate, busy } = counts.refusedBy;
      return {
        inFlight: counts.inFlight,
        refused: reserved + overRate + busy,
        refusedBy: { ...counts.refusedBy },
        abandoned: counts.abandoned,
        queriesPerSecond: rate.perSecond(),
        maxQueriesPerSecond,
      };
    },

    async end() {
      const current = pool;
      pool = undefined;
      await current?.end();
    },
  };
}

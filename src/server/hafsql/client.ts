import "server-only";

import type { QueryResultRow } from "pg";

import { createCircuitBreaker, type CircuitBreaker } from "@/server/circuit-breaker";

import { HafsqlUnavailableError, isAtCapacity, isRetryable } from "./errors";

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
}

export interface HafsqlClientDeps {
  /** Creates the pool on first use. Throws (e.g. `HafsqlConfigError`) if it cannot. */
  createPool: () => HafsqlPool;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  breaker?: CircuitBreaker;
}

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

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const toError = (value: unknown) => (value instanceof Error ? value : new Error(String(value)));

/**
 * The HafSQL client: retry on transient errors, circuit breaker, per-query statement timeout.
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
    now,
  }),
}: HafsqlClientDeps): HafsqlClient {
  let pool: HafsqlPool | undefined;
  const getPool = () => (pool ??= createPool());

  async function runOnce(sql: string, params: readonly unknown[], timeoutMs: number) {
    const connection = await getPool().connect();
    const control = (text: string) =>
      connection.query({ text, query_timeout: CLIENT_TIMEOUT_MARGIN_MS });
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
      // Configuration problems surface here, before the breaker: they are not outages.
      getPool();

      let lastError: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!breaker.canRequest()) throw new HafsqlUnavailableError();
        try {
          const rows = await runOnce(sql, params, timeoutMs);
          breaker.recordSuccess();
          return rows as Row[];
        } catch (error) {
          lastError = error;
          if (isAtCapacity(error)) {
            breaker.trip();
            throw error;
          }
          if (!isRetryable(error)) throw error;
          breaker.recordFailure();
          if (attempt < maxAttempts) await sleep(attempt * RETRY_BACKOFF_MS);
        }
      }
      throw lastError;
    },

    async end() {
      const current = pool;
      pool = undefined;
      await current?.end();
    },
  };
}

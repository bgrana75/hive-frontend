import "server-only";

import { Pool } from "pg";

import { env } from "@/config/env";
import { perfTraceEnabled, sqlLabel, tracePerf, traced } from "@/server/perf-trace";
import { countChainRead, currentRequestAccess, hafsqlAllowed } from "@/server/request-access";
import { singleton } from "@/server/singleton";

import { createHafsqlClient, HAFSQL_POOL_SIZE, type HafsqlClient } from "./client";
import { HafsqlConfigError } from "./errors";
import { hafsqlTypes } from "./type-parsers";

export type { HafsqlClient, HafsqlClientStats, QueryOptions } from "./client";
export { HafsqlBusyError, HafsqlConfigError, HafsqlReservedError, HafsqlUnavailableError, hafsqlOutageOf, type HafsqlOutage } from "./errors";

const REQUIRED = ["HAFSQL_HOST", "HAFSQL_DB", "HAFSQL_USER", "HAFSQL_PASSWORD"] as const;

/** Names of the HAFSQL_* variables that are unset. Empty when HafSQL is configured. */
export function missingHafsqlConfig(): string[] {
  return REQUIRED.filter((name) => env[name] === undefined);
}

function createPool(): Pool {
  const missing = missingHafsqlConfig();
  if (missing.length > 0) throw new HafsqlConfigError(missing);

  const pool = new Pool({
    host: env.HAFSQL_HOST,
    port: env.HAFSQL_PORT,
    database: env.HAFSQL_DB,
    user: env.HAFSQL_USER,
    password: env.HAFSQL_PASSWORD,
    // Certificates are verified. A node with a self-signed certificate needs its CA configured,
    // not verification turned off.
    ssl: env.HAFSQL_SSL,
    types: hafsqlTypes,
    // The public node is shared and has few connection slots; the client bounds the queue (client.ts).
    max: HAFSQL_POOL_SIZE,
    // A new connection costs ~0.7 s (TCP, TLS, authentication: about four round trips) before the
    // query's own two, so with a 5 s idle timeout a quiet site paid it on nearly every page. Three
    // connections stay open while idle: a page reads at most two things from HafSQL at once, and a
    // read that follows another starts while the first connection is still ending its transaction
    // (client.ts returns rows before COMMIT). The others close after a minute. TCP keepalive stops
    // a middlebox from silently dropping the idle ones. Measured in docs/HAFSQL_NOTES.md §17.
    min: 3,
    idleTimeoutMillis: 60_000,
    keepAlive: true,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });
  // An idle connection dropped by the server emits here; without a listener it would crash the
  // process. The pool has already discarded that connection, and the next query reconnects.
  pool.on("error", () => {});
  return perfTraceEnabled() ? withTracedConnect(pool) : pool;
}

/** PERF_TRACE: times each new connection (TCP, TLS, authentication), apart from the queries. */
function withTracedConnect(pool: Pool): Pool {
  const connect = pool.connect.bind(pool);
  const traced = async () => {
    const before = pool.totalCount;
    const startedAt = Date.now();
    const client = await connect();
    if (pool.totalCount > before) tracePerf("hafsql-connect", "new connection", startedAt);
    return client;
  };
  return Object.assign(pool, { connect: traced }) as Pool;
}

/**
 * The HafSQL gateway: the only place `pg` talks to HafSQL. Read-only, parameterised queries.
 *
 * ```ts
 * const rows = await hafsql.query<{ name: string }>(
 *   "SELECT name FROM hafsql.accounts WHERE name = $1", [name], { timeoutMs: 5_000 });
 * ```
 *
 * Column types: see `type-parsers.ts` (timestamps are UTC `Date`s; bigint and numeric are strings).
 * No caching here: cache in the data access layer.
 */
export const hafsql: HafsqlClient = singleton("hafsql", () => {
  const client = createHafsqlClient({
    createPool,
    access: currentRequestAccess,
    allowed: (access) => hafsqlAllowed(access),
    maxQueriesPerSecond: env.HAFSQL_MAX_QUERIES_PER_SECOND,
  });
  const counted: HafsqlClient = {
    ...client,
    query: (sql, params, options) => {
      const access = currentRequestAccess();
      if (hafsqlAllowed(access)) countChainRead("hafsql", access);
      return client.query(sql, params, options);
    },
  };
  if (!perfTraceEnabled()) return counted;
  return { ...counted, query: (sql, params, options) => traced("hafsql", sqlLabel(sql), () => counted.query(sql, params, options)) };
});
export {
  FALLBACK_BUDGET_MS,
  fallbackReader,
  readWithFallback,
  type FallbackBudget,
  type FallbackRead,
  type FallbackReason,
  type FallbackStats,
  type ReadSource,
  type Sourced,
} from "./fallback";

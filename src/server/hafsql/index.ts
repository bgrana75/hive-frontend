import "server-only";

import { Pool } from "pg";

import { env } from "@/config/env";
import { singleton } from "@/server/singleton";

import { createHafsqlClient, type HafsqlClient } from "./client";
import { HafsqlConfigError } from "./errors";
import { hafsqlTypes } from "./type-parsers";

export type { HafsqlClient, QueryOptions } from "./client";
export { HafsqlConfigError, HafsqlUnavailableError, hafsqlOutageOf, type HafsqlOutage } from "./errors";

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
    // The public node is shared and has few connection slots.
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });
  // An idle connection dropped by the server emits here; without a listener it would crash the
  // process. The pool has already discarded that connection, and the next query reconnects.
  pool.on("error", () => {});
  return pool;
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
export const hafsql: HafsqlClient = singleton("hafsql", () =>
  createHafsqlClient({ createPool }),
);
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

import "server-only";

import { brandErrorClass } from "@/lib/branded-error";

/** HAFSQL_* connection settings are missing. Thrown by the first query, never at import. */
export class HafsqlConfigError extends Error {
  readonly missing: readonly string[];

  constructor(missing: readonly string[]) {
    super(`HafSQL is not configured: set ${missing.join(", ")} (see .env.example).`);
    this.name = "HafsqlConfigError";
    this.missing = missing;
  }
}

/** The circuit breaker is open: HafSQL failed repeatedly and is not being called for a while. */
export class HafsqlUnavailableError extends Error {
  constructor() {
    super("HafSQL is unavailable after repeated failures; not retrying for a short while.");
    this.name = "HafsqlUnavailableError";
  }
}

/**
 * Every pool connection is in use and the queue for one is full (HAFSQL_MAX_WAITING): the query is
 * refused at once instead of waiting behind the others. Back-pressure of our own, not a failure of
 * the node: not retried, and not counted by the circuit breaker.
 */
export class HafsqlBusyError extends Error {
  /** `queue`: the pool and its queue are full; `rate`: the queries-per-second budget is spent. */
  readonly limit: "queue" | "rate";
  constructor(limit: "queue" | "rate" = "queue") {
    super(
      limit === "rate"
        ? "HafSQL is busy: this process's queries-per-second budget is spent."
        : "HafSQL is busy: every connection is in use and the queue is full.",
    );
    this.name = "HafsqlBusyError";
    this.limit = limit;
  }
}

/**
 * The request may not query HafSQL: it is an anonymous one and HAFSQL_SIGNED_IN_ONLY is on
 * (src/server/request-access.ts). Not an outage of the node: nothing was sent.
 */
export class HafsqlReservedError extends Error {
  constructor() {
    super("HafSQL is reserved for signed-in readers: this request is answered from the mirror and the Hive API.");
    this.name = "HafsqlReservedError";
  }
}

/**
 * The caller stopped waiting (its read's budget ran out, src/server/read-signal.ts) before the query
 * got a connection or between attempts: it was not sent, or not sent again.
 */
export class HafsqlAbandonedError extends Error {
  constructor() {
    super("HafSQL query abandoned: the caller stopped waiting.");
    this.name = "HafsqlAbandonedError";
  }
}

// The hafsql client is a process singleton shared with the proxy bundle (src/lib/branded-error.ts).
brandErrorClass(HafsqlConfigError, "HafsqlConfigError");
brandErrorClass(HafsqlUnavailableError, "HafsqlUnavailableError");
brandErrorClass(HafsqlBusyError, "HafsqlBusyError");
brandErrorClass(HafsqlReservedError, "HafsqlReservedError");
brandErrorClass(HafsqlAbandonedError, "HafsqlAbandonedError");

interface ErrorLike {
  code?: unknown;
  message?: unknown;
}

const asErrorLike = (error: unknown): ErrorLike =>
  typeof error === "object" && error !== null ? (error as ErrorLike) : {};

const RETRYABLE_NODE_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** SQLSTATEs that mean "the server or pooler is going away or not ready", not "your query is bad". */
const RETRYABLE_SQLSTATES = new Set(["57P01", "57P02", "57P03"]);

/**
 * Transient connection problems that are worth one more attempt: network errors, dropped or refused
 * connections (SQLSTATE class 08), server restarts, and the pool's own connect timeout.
 * A statement timeout (57014) is not retried: running a slow query again only adds load.
 */
export function isRetryable(error: unknown): boolean {
  const { code, message } = asErrorLike(error);
  if (typeof code === "string") {
    if (RETRYABLE_NODE_CODES.has(code) || RETRYABLE_SQLSTATES.has(code)) return true;
    if (code.startsWith("08")) return true;
  }
  if (typeof message === "string") {
    return (
      message.includes("Connection terminated") ||
      message.includes("timeout exceeded when trying to connect") ||
      message.includes("Query read timeout")
    );
  }
  return false;
}

/**
 * The server or its pooler is at capacity (`max_client_conn` from PgBouncer, SQLSTATE 53300 from
 * Postgres). Retrying makes it worse: fail at once and open the circuit.
 */
export function isAtCapacity(error: unknown): boolean {
  const { code, message } = asErrorLike(error);
  return (
    code === "53300" || (typeof message === "string" && message.includes("max_client_conn"))
  );
}

/** Why HafSQL could not answer, when the failure is about availability and not about the query. */
export type HafsqlOutage = "breaker-open" | "not-configured" | "unavailable" | "timeout" | "busy" | "reserved";

/** SQLSTATE of a statement cancelled by its `statement_timeout`. */
export const STATEMENT_TIMEOUT = "57014";

/** The statement ran out of its `statement_timeout` on the node. */
export const isStatementTimeout = (error: unknown): boolean => asErrorLike(error).code === STATEMENT_TIMEOUT;

/**
 * Whether `error` means HafSQL is not answering (so another source may answer instead), and why:
 * the circuit is open, HAFSQL_* is not set, the connection failed or the node is full, the
 * statement ran out of time, or our pool is saturated (busy). Null for every other error (bad SQL, a type error, a bug): those must
 * surface, never be hidden behind a fallback.
 */
export function hafsqlOutageOf(error: unknown): HafsqlOutage | null {
  if (error instanceof HafsqlUnavailableError) return "breaker-open";
  if (error instanceof HafsqlConfigError) return "not-configured";
  if (error instanceof HafsqlBusyError || error instanceof HafsqlAbandonedError) return "busy";
  if (error instanceof HafsqlReservedError) return "reserved";
  if (isStatementTimeout(error)) return "timeout";
  if (isRetryable(error) || isAtCapacity(error)) return "unavailable";
  return null;
}

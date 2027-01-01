import "server-only";

import { z } from "zod";

import { brandErrorClass } from "@/lib/branded-error";
import { createRateWindow, type RateWindow } from "@/lib/rate-window";
import { createCircuitBreaker, type CircuitBreaker } from "@/server/circuit-breaker";
import { detached } from "@/server/detached";
import { currentReadSignal } from "@/server/read-signal";

/**
 * JSON-RPC params. Most APIs take an array (`condenser_api.get_accounts`, `[["alice"]]`);
 * `rc_api.*`, `bridge.*` and `database_api.*` take a plain object (`{ accounts: ["alice"] }`).
 * Wrapping an object in an array fails with "Bad Cast … array_type to Object".
 */
export type RpcParams = readonly unknown[] | Readonly<Record<string, unknown>>;

export interface CallOptions {
  /** Per-node timeout for this call. Default 8 s. */
  timeoutMs?: number;
  /**
   * Aborts the whole call, across all nodes. Combined with the read signal in force
   * (src/server/read-signal.ts: a `readWithFallback` whose deadline passed stops its calls).
   */
  signal?: AbortSignal;
}

export interface HiveRpcClient {
  /**
   * Calls `method` on a healthy node with room (the starting node rotates from call to call),
   * failing over to the next on network errors, timeouts, rate limits and server errors. The result
   * is validated with `schema`. Refused at once (kind "busy") when the budget is spent or no node
   * has room: the caller degrades instead of queueing.
   */
  call<Schema extends z.ZodType>(
    method: string,
    params: RpcParams,
    schema: Schema,
    options?: CallOptions,
  ): Promise<z.infer<Schema>>;
  stats(): HiveRpcStats;
  /** True while calls are being refused (within the last SATURATED_WINDOW_MS): admission sheds anonymous page loads then. */
  saturated(): boolean;
}

/** How long after a refused call the client still counts as saturated. */
export const SATURATED_WINDOW_MS = 1_000;

/** One node's state for /api/health. The nodes are public URLs. */
export interface HiveRpcNodeStats {
  node: string;
  /** `cooling`: rate-limiting us (429, or 503 with Retry-After) until `coolingUntil`; `failing`: skipped after failures. */
  state: "healthy" | "cooling" | "failing";
  coolingUntil: string | null;
  inFlight: number;
  callsPerSecond: number;
  /** Since the process started. */
  calls: number;
  rateLimited: number;
  failures: number;
}

export interface HiveRpcStats {
  callsPerSecond: number;
  maxCallsPerSecond: number;
  /** Calls refused without trying a node (budget spent or no node with room), since the process started. */
  refused: number;
  nodes: HiveRpcNodeStats[];
}

/** The politeness limits (src/config: HIVE_RPC_*). */
export interface HiveRpcLimits {
  /** Calls per second across every node. */
  maxCallsPerSecond: number;
  /** Calls per second to one node. */
  nodeMaxCallsPerSecond: number;
  /** Calls running at once on one node. */
  nodeMaxConcurrent: number;
}

export const DEFAULT_HIVE_RPC_LIMITS: HiveRpcLimits = { maxCallsPerSecond: 12, nodeMaxCallsPerSecond: 4, nodeMaxConcurrent: 4 };

export type HiveRpcErrorKind =
  /** The node answered with a JSON-RPC error: the request itself was refused. Not retried. */
  | "rpc"
  /** No node gave a usable answer. */
  | "unavailable"
  /** Not tried: the call budget is spent, or every node is rate-limiting us, failing or at its cap. */
  | "busy"
  /** The node answered, but the result does not match the schema. */
  | "invalid-response";

export class HiveRpcError extends Error {
  readonly kind: HiveRpcErrorKind;
  readonly method: string;
  /** JSON-RPC error code, for kind "rpc". */
  readonly code?: number;

  constructor(
    kind: HiveRpcErrorKind,
    method: string,
    message: string,
    options: { code?: number; cause?: unknown } = {},
  ) {
    super(`${method}: ${message}`, { cause: options.cause });
    this.name = "HiveRpcError";
    this.kind = kind;
    this.method = method;
    this.code = options.code;
  }
}

// The client is a process singleton shared with the proxy bundle (src/lib/branded-error.ts).
brandErrorClass(HiveRpcError, "HiveRpcError");

export interface HiveRpcClientDeps {
  nodes: readonly string[];
  fetch?: typeof fetch;
  now?: () => number;
  limits?: HiveRpcLimits;
  /** Index of the node a call starts at (default: the next one, round robin). Tests pin it. */
  startAt?: () => number;
}

export const DEFAULT_RPC_TIMEOUT_MS = 8_000;
/** Most nodes tried for one call, so a call is bounded at MAX_NODES_PER_CALL × timeout. */
export const MAX_NODES_PER_CALL = 3;
/** A node that fails this many calls in a row is skipped for NODE_COOLDOWN_MS. */
export const NODE_FAILURE_THRESHOLD = 2;
export const NODE_COOLDOWN_MS = 30_000;
/**
 * A node that rate-limits us (HTTP 429, or 503 with Retry-After) is left alone for its Retry-After,
 * else for this long, doubled on each further rate limit in a row up to RATE_LIMIT_MAX_COOLDOWN_MS.
 */
export const RATE_LIMIT_COOLDOWN_MS = 60_000;
export const RATE_LIMIT_MAX_COOLDOWN_MS = 10 * 60_000;

/**
 * JSON-RPC errors that mean "this node is broken right now", not "your request is wrong":
 * -32603 internal error (also what API proxies return when their upstream fails).
 */
const NODE_SIDE_RPC_CODES = new Set([-32603]);

const rpcErrorSchema = z.object({ code: z.number(), message: z.string() });

/** A failure that means "try the next node". */
class NodeFailure extends Error {}

/** The node is rate-limiting us: try the next, and leave this one alone for `retryAfterMs` (or the backoff). */
class NodeRateLimited extends NodeFailure {
  constructor(
    message: string,
    readonly retryAfterMs: number | null,
  ) {
    super(message);
  }
}

/** A Retry-After header (seconds, or an HTTP date) in ms from `now`; null when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export function createHiveRpcClient({
  nodes,
  fetch: fetchFn = fetch,
  now = Date.now,
  limits = DEFAULT_HIVE_RPC_LIMITS,
  startAt,
}: HiveRpcClientDeps): HiveRpcClient {
  if (nodes.length === 0) throw new Error("Hive RPC needs at least one node");

  interface NodeState {
    node: string;
    breaker: CircuitBreaker;
    rate: RateWindow;
    inFlight: number;
    coolingUntil: number;
    /** Rate limits in a row, for the backoff; reset by a good answer. */
    rateLimitStreak: number;
    calls: number;
    rateLimited: number;
    failures: number;
  }
  const states: NodeState[] = nodes.map((node) => ({
    node,
    breaker: createCircuitBreaker({ failureThreshold: NODE_FAILURE_THRESHOLD, cooldownMs: NODE_COOLDOWN_MS, now }),
    rate: createRateWindow({ perSecond: limits.nodeMaxCallsPerSecond, now }),
    inFlight: 0,
    coolingUntil: 0,
    rateLimitStreak: 0,
    calls: 0,
    rateLimited: 0,
    failures: 0,
  }));
  const budget = createRateWindow({ perSecond: limits.maxCallsPerSecond, now });
  let refused = 0;
  let refusedAt = Number.NEGATIVE_INFINITY;
  let next = 0;
  const firstIndex = startAt ?? (() => next++ % states.length);

  /** The nodes in the order this call tries them: from the rotating start, skipping ones rate-limiting us. */
  const order = (): NodeState[] => {
    const start = firstIndex() % states.length;
    return [...states.slice(start), ...states.slice(0, start)].filter((state) => state.coolingUntil <= now());
  };

  /** Whether `state` may take a call now; spends its per-second budget when it may. */
  const admit = (state: NodeState): boolean =>
    state.inFlight < limits.nodeMaxConcurrent && state.breaker.canRequest() && state.rate.take();

  const coolDown = (state: NodeState, failure: NodeRateLimited) => {
    state.rateLimited += 1;
    state.rateLimitStreak += 1;
    const backoff = Math.min(RATE_LIMIT_MAX_COOLDOWN_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** (state.rateLimitStreak - 1));
    state.coolingUntil = now() + Math.min(RATE_LIMIT_MAX_COOLDOWN_MS, failure.retryAfterMs ?? backoff);
  };

  let requestId = 0;

  async function callNode(
    node: string,
    method: string,
    params: RpcParams,
    timeoutMs: number,
    signal: AbortSignal | undefined,
  ): Promise<unknown> {
    // The timer is cleared when the call ends, and it and the connection are made outside the
    // request's context (src/server/detached.ts): neither keeps a finished request in memory.
    const timeout = new AbortController();
    const timer = detached(() => setTimeout(() => timeout.abort(), timeoutMs));
    try {
      return await readNode(node, method, params, timeoutMs, signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal, signal, timeout.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readNode(
    node: string,
    method: string,
    params: RpcParams,
    timeoutMs: number,
    combined: AbortSignal,
    signal: AbortSignal | undefined,
    timeout: AbortSignal,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await detached(() =>
        fetchFn(node, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", method, params, id: ++requestId }),
          signal: combined,
          cache: "no-store",
        }),
      );
    } catch (error) {
      if (signal?.aborted) throw error;
      const reason = timeout.aborted ? `timed out after ${timeoutMs} ms` : "network error";
      throw new NodeFailure(`${node}: ${reason}`, { cause: error });
    }

    if (!response.ok) {
      // Release the connection now: an unread body holds it (and its buffers) until collected.
      await response.body?.cancel().catch(() => {});
      const retryAfter = retryAfterMs(response.headers.get("retry-after"), now());
      if (response.status === 429 || (response.status === 503 && retryAfter !== null)) {
        throw new NodeRateLimited(`${node}: rate-limited (HTTP ${response.status})`, retryAfter);
      }
      throw new NodeFailure(`${node}: HTTP ${response.status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new NodeFailure(`${node}: response is not JSON`, { cause: error });
    }

    if (typeof body !== "object" || body === null) {
      throw new NodeFailure(`${node}: not a JSON-RPC response`);
    }
    if ("error" in body) {
      const rpcError = rpcErrorSchema.safeParse(body.error);
      if (!rpcError.success) throw new NodeFailure(`${node}: malformed JSON-RPC error`);
      const { code, message } = rpcError.data;
      if (NODE_SIDE_RPC_CODES.has(code)) throw new NodeFailure(`${node}: ${message}`);
      throw new HiveRpcError("rpc", method, message, { code });
    }
    if (!("result" in body)) throw new NodeFailure(`${node}: not a JSON-RPC response`);
    return body.result;
  }

  return {
    async call(method, params, schema, { timeoutMs = DEFAULT_RPC_TIMEOUT_MS, signal: own } = {}) {
      const ambient = currentReadSignal();
      const signal = own && ambient ? AbortSignal.any([own, ambient]) : (own ?? ambient);
      const failures: string[] = [];
      let tried = 0;

      for (const state of order()) {
        if (tried >= MAX_NODES_PER_CALL) break;
        signal?.throwIfAborted();
        if (state.coolingUntil > now() || !admit(state)) continue;
        if (!budget.take()) break;
        tried += 1;
        state.calls += 1;
        state.inFlight += 1;
        let result: unknown;
        try {
          result = await callNode(state.node, method, params, timeoutMs, signal);
        } catch (error) {
          if (!(error instanceof NodeFailure)) {
            // The node answered properly (a JSON-RPC error), so it is healthy.
            if (error instanceof HiveRpcError) {
              state.breaker.recordSuccess();
              state.rateLimitStreak = 0;
            }
            throw error;
          }
          if (error instanceof NodeRateLimited) coolDown(state, error);
          else {
            state.failures += 1;
            state.breaker.recordFailure();
          }
          failures.push(error.message);
          continue;
        } finally {
          state.inFlight -= 1;
        }
        state.breaker.recordSuccess();
        state.rateLimitStreak = 0;

        const validated = schema.safeParse(result);
        if (!validated.success) {
          throw new HiveRpcError("invalid-response", method, z.prettifyError(validated.error), {
            cause: validated.error,
          });
        }
        return validated.data;
      }

      if (tried === 0) {
        refused += 1;
        refusedAt = now();
        throw new HiveRpcError("busy", method, "no node has room: the call budget is spent, or every node is rate-limiting us, failing or at its cap");
      }
      throw new HiveRpcError("unavailable", method, `no node answered (${failures.join("; ")})`);
    },

    saturated: () => now() - refusedAt < SATURATED_WINDOW_MS,

    stats: () => ({
      callsPerSecond: budget.perSecond(),
      maxCallsPerSecond: limits.maxCallsPerSecond,
      refused,
      nodes: states.map((state) => ({
        node: state.node,
        state: state.coolingUntil > now() ? "cooling" : state.breaker.canRequest() ? "healthy" : "failing",
        coolingUntil: state.coolingUntil > now() ? new Date(state.coolingUntil).toISOString() : null,
        inFlight: state.inFlight,
        callsPerSecond: state.rate.perSecond(),
        calls: state.calls,
        rateLimited: state.rateLimited,
        failures: state.failures,
      })),
    }),
  };
}

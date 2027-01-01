import "server-only";

import { z } from "zod";

import { brandErrorClass } from "@/lib/branded-error";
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
   * Calls `method` on the first healthy node, failing over to the next on network errors,
   * timeouts and server errors. The result is validated with `schema`.
   */
  call<Schema extends z.ZodType>(
    method: string,
    params: RpcParams,
    schema: Schema,
    options?: CallOptions,
  ): Promise<z.infer<Schema>>;
}

export type HiveRpcErrorKind =
  /** The node answered with a JSON-RPC error: the request itself was refused. Not retried. */
  | "rpc"
  /** No node gave a usable answer. */
  | "unavailable"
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
}

export const DEFAULT_RPC_TIMEOUT_MS = 8_000;
/** Most nodes tried for one call, so a call is bounded at MAX_NODES_PER_CALL × timeout. */
export const MAX_NODES_PER_CALL = 3;
/** A node that fails this many calls in a row is skipped for NODE_COOLDOWN_MS. */
export const NODE_FAILURE_THRESHOLD = 2;
export const NODE_COOLDOWN_MS = 30_000;

/**
 * JSON-RPC errors that mean "this node is broken right now", not "your request is wrong":
 * -32603 internal error (also what API proxies return when their upstream fails).
 */
const NODE_SIDE_RPC_CODES = new Set([-32603]);

const rpcErrorSchema = z.object({ code: z.number(), message: z.string() });

/** A failure that means "try the next node". */
class NodeFailure extends Error {}

export function createHiveRpcClient({
  nodes,
  fetch: fetchFn = fetch,
  now = Date.now,
}: HiveRpcClientDeps): HiveRpcClient {
  if (nodes.length === 0) throw new Error("Hive RPC needs at least one node");

  const breakers = new Map<string, CircuitBreaker>(
    nodes.map((node) => [
      node,
      createCircuitBreaker({
        failureThreshold: NODE_FAILURE_THRESHOLD,
        cooldownMs: NODE_COOLDOWN_MS,
        now,
      }),
    ]),
  );

  /** Healthy nodes in configured order; if none is healthy, every node (better than nothing). */
  const candidates = () => {
    const healthy = nodes.filter((node) => breakers.get(node)?.canRequest());
    return (healthy.length > 0 ? healthy : nodes).slice(0, MAX_NODES_PER_CALL);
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

      for (const node of candidates()) {
        signal?.throwIfAborted();
        const breaker = breakers.get(node);
        let result: unknown;
        try {
          result = await callNode(node, method, params, timeoutMs, signal);
        } catch (error) {
          if (!(error instanceof NodeFailure)) {
            // The node answered properly (a JSON-RPC error), so it is healthy.
            if (error instanceof HiveRpcError) breaker?.recordSuccess();
            throw error;
          }
          breaker?.recordFailure();
          failures.push(error.message);
          continue;
        }
        breaker?.recordSuccess();

        const validated = schema.safeParse(result);
        if (!validated.success) {
          throw new HiveRpcError("invalid-response", method, z.prettifyError(validated.error), {
            cause: validated.error,
          });
        }
        return validated.data;
      }

      throw new HiveRpcError("unavailable", method, `no node answered (${failures.join("; ")})`);
    },
  };
}

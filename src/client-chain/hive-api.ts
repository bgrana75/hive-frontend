import type { z } from "zod";

import { PUBLIC_HIVE_NODES } from "@/config/hive-nodes";

/**
 * The reader's browser talking to public Hive API nodes (docs/HAFSQL_NOTES.md §20): JSON-RPC over
 * `fetch`, each call starting at the next node in turn and failing over to the others on a network
 * error, a timeout, a rate limit or a server error; a node that failed rests a while. Answers are
 * validated with the caller's zod schema. Nothing about the reader is sent: no cookies, no referrer,
 * no account name beyond what the page itself asks about.
 */

/** One node's wait before the next one is tried. */
export const NODE_TIMEOUT_MS = 4_000;
/** How long a node that failed or rate-limited is skipped (while others remain). */
export const NODE_REST_MS = 30_000;
/** Calls in flight at once from one tab. */
const MAX_IN_FLIGHT = 4;

export type HiveApiErrorKind = "unknown" | "unavailable" | "invalid";

/** `unknown`: the node says the key does not exist; `unavailable`: no node answered; `invalid`: the answer did not parse. */
export class HiveApiError extends Error {
  constructor(
    readonly kind: HiveApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "HiveApiError";
  }
}

/** hivemind's "does not exist" family (JSON-RPC -32602): an unknown key, not a failure. */
const UNKNOWN = /does not exist|not found|name is not valid/i;

export interface HiveApiDeps {
  nodes?: readonly string[];
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export interface HiveApi {
  call<T>(method: string, params: unknown, schema: z.ZodType<T>): Promise<T>;
}

export function createHiveApi({ nodes = PUBLIC_HIVE_NODES, fetch: send = (...args) => fetch(...args), now = Date.now, timeoutMs = NODE_TIMEOUT_MS }: HiveApiDeps = {}): HiveApi {
  let next = Math.floor(Math.random() * nodes.length);
  const restingUntil = new Map<string, number>();
  let inFlight = 0;
  const waiting: (() => void)[] = [];

  const slot = async () => {
    while (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve));
    inFlight += 1;
  };
  const release = () => {
    inFlight -= 1;
    waiting.shift()?.();
  };

  /** The nodes in the order this call tries them: the next in turn first, resting ones last. */
  const order = (): string[] => {
    const start = next;
    next = (next + 1) % nodes.length;
    const turn = nodes.map((_, index) => nodes[(start + index) % nodes.length]);
    const at = now();
    return [...turn.filter((node) => (restingUntil.get(node) ?? 0) <= at), ...turn.filter((node) => (restingUntil.get(node) ?? 0) > at)];
  };

  return {
    async call(method, params, schema) {
      await slot();
      try {
        let lastError = "no node answered";
        let invalid = false;
        for (const node of order()) {
          let response: Response;
          try {
            response = await send(node, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
              credentials: "omit",
              referrerPolicy: "no-referrer",
              cache: "no-store",
              signal: AbortSignal.timeout(timeoutMs),
            });
          } catch (error) {
            restingUntil.set(node, now() + NODE_REST_MS);
            lastError = error instanceof Error ? error.name : "network";
            continue;
          }
          if (!response.ok) {
            restingUntil.set(node, now() + NODE_REST_MS);
            lastError = `HTTP ${response.status}`;
            continue;
          }
          const body = (await response.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
          if (body?.error) {
            if (UNKNOWN.test(body.error.message ?? "")) throw new HiveApiError("unknown", body.error.message ?? "unknown");
            restingUntil.set(node, now() + NODE_REST_MS);
            lastError = "rpc error";
            continue;
          }
          // Not JSON-RPC (a proxy's error page with status 200), or an answer this node shapes differently: the next node.
          const parsed = body === null ? null : schema.safeParse(body.result);
          if (!parsed?.success) {
            restingUntil.set(node, now() + NODE_REST_MS);
            invalid ||= parsed !== null;
            lastError = parsed === null ? "not JSON-RPC" : "did not parse";
            continue;
          }
          return parsed.data;
        }
        throw new HiveApiError(invalid ? "invalid" : "unavailable", `${method}: ${lastError}`);
      } finally {
        release();
      }
    },
  };
}

let shared: HiveApi | null = null;

/** The tab's one client. */
export const hiveApi = (): HiveApi => (shared ??= createHiveApi());

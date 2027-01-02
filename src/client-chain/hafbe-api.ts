import type { z } from "zod";

import { HAFBE_API_NODES } from "@/config/hive-nodes";

import { HiveApiError, NODE_TIMEOUT_MS } from "./hive-api";

/**
 * The reader's browser asking the HAF block explorer's REST API (`/hafbe-api`) on public nodes:
 * a GET per page, starting at the next node in turn and failing over to the other on a network
 * error, a timeout or a bad answer (a 404 is `unknown`, not a failure); validated with the caller's zod schema. Nothing about the reader
 * is sent: no cookies, no referrer.
 */

export interface HafbeApiDeps {
  nodes?: readonly string[];
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface HafbeApi {
  get<T>(path: string, query: Record<string, string | number>, schema: z.ZodType<T>): Promise<T>;
}

export function createHafbeApi({ nodes = HAFBE_API_NODES, fetch: send = (...args) => fetch(...args), timeoutMs = NODE_TIMEOUT_MS }: HafbeApiDeps = {}): HafbeApi {
  let next = Math.floor(Math.random() * nodes.length);
  return {
    async get(path, query, schema) {
      const start = next;
      next = (next + 1) % nodes.length;
      const search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])).toString();
      let invalid = false;
      for (let index = 0; index < nodes.length; index++) {
        const node = nodes[(start + index) % nodes.length];
        try {
          const response = await send(`${node}/hafbe-api${path}?${search}`, {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            signal: AbortSignal.timeout(timeoutMs),
          });
          // The explorer's "no such witness" (a 404 with a JSON body): an unknown key, not a failure.
          if (response.status === 404) throw new HiveApiError("unknown", `hafbe-api ${path}: not found`);
          if (!response.ok) continue;
          const parsed = schema.safeParse(await response.json());
          if (parsed.success) return parsed.data;
          invalid = true;
        } catch (error) {
          if (error instanceof HiveApiError) throw error;
          // The next node.
        }
      }
      throw new HiveApiError(invalid ? "invalid" : "unavailable", `hafbe-api ${path}: no node answered`);
    },
  };
}

let shared: HafbeApi | null = null;

/** The tab's one client. */
export const hafbeApi = (): HafbeApi => (shared ??= createHafbeApi());

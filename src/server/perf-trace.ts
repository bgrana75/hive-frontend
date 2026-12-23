import "server-only";

import { env } from "@/config/env";

/**
 * Opt-in timing of gateway reads (`PERF_TRACE=true`), for attributing a cold page load to its
 * reads: one line per read on stdout,
 *
 *     perf <start epoch ms> <duration ms> <source> <label>
 *
 * which `scripts/perf-cold-load.mjs` matches to the request it timed (by time window). Labels name
 * the read (a fallback read's name, an RPC method, a table), never parameters, account names or
 * bodies. Off by default: the gateways then pay one boolean check per read.
 */

export type PerfSource = "hafsql" | "hafsql-connect" | "db" | "rpc" | "read";

export const perfTraceEnabled = (): boolean => env.PERF_TRACE;

/** Writes one trace line for a read that started at `startedAt` (epoch ms) and ended now. */
export function tracePerf(source: PerfSource, label: string, startedAt: number): void {
  if (!env.PERF_TRACE) return;
  const start = Math.round(startedAt);
  console.log(`perf ${start} ${Date.now() - start} ${source} ${label}`);
}

/** Runs `run` and traces it (also when it throws). */
export async function traced<T>(source: PerfSource, label: string, run: () => Promise<T>): Promise<T> {
  if (!env.PERF_TRACE) return run();
  const startedAt = Date.now();
  try {
    return await run();
  } finally {
    tracePerf(source, label, startedAt);
  }
}

/**
 * A short, parameter-free label for a SQL statement: the tables it reads, in order of first
 * mention (`hivemind_app.hive_accounts_view`, `"public"."content"` → `content`).
 */
export function sqlLabel(sql: string): string {
  const tables: string[] = [];
  for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+((?:"?\w+"?\.)?"?\w+"?)/gi)) {
    const name = match[1]!.replaceAll('"', "").replace(/^public\./, "");
    if (!tables.includes(name) && !/^(unnest|lateral|page|t|k)$/i.test(name)) tables.push(name);
    if (tables.length === 3) break;
  }
  return tables.length > 0 ? tables.join("+") : sql.trim().split(/\s+/, 2).join(" ");
}

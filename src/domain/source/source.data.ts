import "server-only";

import { cacheLife } from "next/cache";

import type { ReadSource } from "@/server/hafsql";

import { FALLBACK_CACHE_LIFE } from "./source";

export type { ReadSource } from "@/server/hafsql";

/**
 * Inside a `"use cache"` function, after its reads: when any of them came from the Hive API
 * fallback, the result is cached for FALLBACK_CACHE_LIFE at most. The function keeps its own
 * `cacheLife` call; Next.js applies the shorter of each value when two calls run
 * (api-reference/functions/cacheLife.md, "Conditional cache lifetimes"). A failure is thrown,
 * so it is never cached.
 */
export function shortenOnFallback(...sources: readonly (ReadSource | undefined)[]): void {
  if (sources.includes("fallback")) cacheLife(FALLBACK_CACHE_LIFE);
}

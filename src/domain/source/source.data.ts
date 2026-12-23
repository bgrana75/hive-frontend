import "server-only";

import { cacheLife } from "next/cache";

import { createRecentShare } from "@/lib/recent-share";
import type { ReadSource } from "@/server/hafsql";
import { singleton } from "@/server/singleton";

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

/**
 * The proxy's existence check (src/domain/existence) and the page right after it read the same row
 * (a profile, a post outside the mirror), but the page's read sits in a `"use cache"` function the
 * proxy cannot reach. Both go through this: the second read within a few seconds gets the first
 * one's answer (or joins it while it runs) instead of asking HafSQL again. Failures are not shared.
 */
export const shareRecentRead = singleton("recent-reads", () => createRecentShare({ ttlMs: 10_000 }));

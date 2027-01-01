import "server-only";

import { cacheLife } from "next/cache";
import { connection } from "next/server";

import { createRecentShare } from "@/lib/recent-share";
import type { ReadSource } from "@/server/hafsql";
import { expectedRefusal, ReadRefusedError, refusalLog } from "@/server/refusal";
import { currentRequestAccess } from "@/server/request-access";
import { singleton } from "@/server/singleton";

import { FALLBACK_CACHE_LIFE, REFUSED_CACHE_LIFE } from "./source";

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
 * THE wrapper for an optional read inside a `"use cache"` function (docs/HAFSQL_NOTES.md §16
 * "Expected refusals"): runs `read`; when a gateway refuses it on purpose (HafSQL reserved for
 * signed-in readers, a call budget or pool spent: `expectedRefusal`), returns `whenRefused`, the
 * read's documented "not available now" value, and caches the result for seconds only
 * (`REFUSED_CACHE_LIFE`: entries are shared, and the next signed-in reader can read it for real). Nothing is thrown into the render and nothing is logged per refusal: one summary line per
 * read and reason per minute, counts in /api/health. Any other error is rethrown.
 */
export async function refusable<T, R>(name: string, read: () => Promise<T>, whenRefused: R): Promise<T | R> {
  try {
    return await read();
  } catch (error) {
    const reason = expectedRefusal(error);
    if (reason === null) throw error;
    refusalLog.record(name, reason);
    cacheLife(REFUSED_CACHE_LIFE);
    return whenRefused;
  }
}

/**
 * For a helper whose contract already has a "cannot read now" null (the chain part of a list,
 * `archivePage`): runs `read`, and on an expected refusal counts it and returns null. No cache life
 * of its own: the caller shortens its cache for that null, as it does for an outage.
 */
export async function nullWhenRefused<T>(name: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    const reason = expectedRefusal(error);
    if (reason === null) throw error;
    refusalLog.record(name, reason);
    return null;
  }
}

/** Whether `error` is an expected refusal (`expectedRefusal`), for a page that catches one to show its error state. */
export const isExpectedRefusal = (error: unknown): boolean => expectedRefusal(error) !== null;

/** The refusal value of a cached read that has no other "not available now" value (`refusable`). */
export const REFUSED = "refused" as const;
export type Refused = typeof REFUSED;

/**
 * Outside the cache: the cached read's value, or `ReadRefusedError` (itself an expected refusal) when
 * it was refused, for callers that cannot do without it; they catch it, or a `refusable` above does.
 */
export function unlessRefused<T>(name: string, value: T | Refused): T {
  if (value === REFUSED) throw new ReadRefusedError(name, "busy");
  return value;
}

/**
 * The proxy's existence check (src/domain/existence) and the page right after it read the same row
 * (a profile, a post outside the mirror), but the page's read sits in a `"use cache"` function the
 * proxy cannot reach. Both go through this: the second read within a few seconds gets the first
 * one's answer (or joins it while it runs) instead of asking HafSQL again. Failures are not shared.
 */
export const shareRecentRead = singleton("recent-reads", () => createRecentShare({ ttlMs: 10_000 }));

/**
 * Whether this page's chain data is read by the reader's browser (docs/HAFSQL_NOTES.md §20): the
 * proxy marked the request (an anonymous reader of a post, snap or profile page, BROWSER_CHAIN_READS
 * on). Such a page reads our mirror only and renders the browser views for the rest; it must never
 * call a chain-backed read (the gateways would refuse it, and a cached refusal is shared). Request
 * data: call it outside any `"use cache"` function.
 */
export async function readsChainInBrowser(): Promise<boolean> {
  await connection();
  return currentRequestAccess()?.browserReads === true;
}

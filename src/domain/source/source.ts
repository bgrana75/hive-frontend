/**
 * Data sources: what the HafSQL → Hive API fallback (src/server/hafsql/fallback.ts) means for cached
 * results and DTOs. Pure; the server side is `source.data.ts`. docs/HAFSQL_NOTES.md §16.
 */

/**
 * A result the fallback gave lives at most this long, so the page returns to HafSQL (and our
 * mirror) soon after it recovers: revalidate within 30 s, drop an idle entry after 2 minutes.
 * Applied on top of the function's own cache life; Next.js keeps the shorter of each value.
 */
/** Where a result came from: HafSQL (or our mirror), or the Hive API fallback. */
export type ReadSource = "primary" | "fallback";

export const FALLBACK_CACHE_LIFE = { stale: 15, revalidate: 30, expire: 120 } as const;

/**
 * A result whose read was refused (`refusable` in source.data.ts) lives only seconds: cached entries
 * are shared by every reader, and the next signed-in reader (or the next second's budget) can read it
 * for real. Long enough that a burst of anonymous requests does not retry the refused read each time.
 */
export const REFUSED_CACHE_LIFE = { stale: 5, revalidate: 5, expire: 15 } as const;

/**
 * Set on a DTO when the fallback could give only part of it (a capped list, an unknown order, a
 * thread too big to read): the UI says so with the one `DegradedNotice` instead of showing a
 * wrong count or an empty list as if it were complete. Absent when the data is complete, from
 * either source.
 */
export interface Degradable {
  /** `"refused"`: nothing could be read now (an expected refusal, `refusable` in source.data.ts): the notice says so. */
  degraded?: true | "refused";
}

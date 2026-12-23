/**
 * Shares one run of an async read between callers that ask for the same key within `ttlMs`:
 * while it runs, and for a short while after it succeeds. A failed run is forgotten at once, so a
 * failure is never handed to a later caller. Holds at most `max` keys (oldest dropped first).
 *
 * For a read made twice in quick succession by two parts of one page load that cannot share a
 * cache, e.g. the request proxy's existence check and the page's own (`use cache`) read of the
 * same row. Not a cache: keep `ttlMs` to seconds.
 */
export interface RecentShare {
  <T>(key: string, run: () => Promise<T>): Promise<T>;
}

export function createRecentShare({ ttlMs, max = 500, now = Date.now }: { ttlMs: number; max?: number; now?: () => number }): RecentShare {
  const entries = new Map<string, { value: Promise<unknown>; until: number }>();
  return <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const at = now();
    const known = entries.get(key);
    if (known && known.until > at) return known.value as Promise<T>;
    entries.delete(key);
    const value = run();
    // Until it settles the entry never expires; afterwards it lives `ttlMs`, or ends on failure.
    entries.set(key, { value, until: Number.POSITIVE_INFINITY });
    value.then(
      () => {
        const entry = entries.get(key);
        if (entry?.value === value) entry.until = now() + ttlMs;
      },
      () => {
        if (entries.get(key)?.value === value) entries.delete(key);
      },
    );
    while (entries.size > max) entries.delete(entries.keys().next().value as string);
    return value;
  };
}

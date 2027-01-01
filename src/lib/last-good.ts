/**
 * The last good answer per key, for when every source fails: plain values only (never a promise,
 * which would keep the request that made it in memory), at most `max` keys, the least recently
 * stored dropped first.
 */
export interface LastGood<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
}

export function createLastGood<T>({ max }: { max: number }): LastGood<T> {
  const entries = new Map<string, T>();
  return {
    get: (key) => entries.get(key),
    set(key, value) {
      entries.delete(key);
      entries.set(key, value);
      while (entries.size > max) entries.delete(entries.keys().next().value as string);
    },
  };
}

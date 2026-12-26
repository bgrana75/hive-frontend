/**
 * What a list looked like when the reader left it (its loaded pages and the scroll position),
 * remembered per browser-history entry so that going back to that entry brings the same list back,
 * and nothing else does: a new visit is a new history entry, which has no memory.
 *
 * Pure rules over a `Storage`-like object (the tab's `sessionStorage` in the browser, a map in
 * tests): the identity of a remembered list, who may read it back, how long, and how much is kept.
 * The browser side is `src/components/list` (`useRememberedState`, `usePagedList`).
 */

export const LIST_MEMORY = {
  /**
   * A list whose first page the server gave longer ago than this is not shown again as current:
   * going back to it starts over from a fresh first page at the top (`isStaleList`).
   */
  maxAgeMs: 30 * 60_000,
  /** A remembered list is kept this long after it was left (so that going back can tell it is stale). */
  keepMs: 24 * 60 * 60_000,
  /** At most this many lists are kept in the tab; the least recently saved goes first. */
  maxLists: 8,
  /** A list with more pages than this is not remembered (going back shows it fresh). */
  maxPages: 12,
  /** Nor one whose JSON is longer than this (characters; sessionStorage holds about 5 M per site). */
  maxChars: 900_000,
  /** Cards already reported as seen, per history entry: at most this many entries and keys each. */
  maxSeenEntries: 24,
  maxSeenKeys: 600,
} as const;

/** Who is reading: an account, `null` logged out. Public lists use `PUBLIC_LIST`. */
export type ListViewer = string | null;

/** The viewer key of a list that is the same for everyone (its viewer state comes in separately). */
export const PUBLIC_LIST = "*";

/**
 * Where the reader was: the window's scroll position, and the item at the top of the screen (its
 * position among the page's items and its distance from the top of the window), which survives
 * pictures above it loading at another height.
 */
export interface ListScroll {
  y: number;
  anchor: { index: number; offset: number } | null;
}

export interface RememberedList<T> {
  value: T;
  scroll: ListScroll;
  /** When the reader left it (ms). */
  savedAt: number;
  /** When the server gave its first page (ms): the age of what it shows. */
  loadedAt: number;
}

/** Is a list whose first page came at `loadedAt` too old to show again as current? */
export function isStaleList(loadedAt: number, now: number): boolean {
  return now - loadedAt > LIST_MEMORY.maxAgeMs;
}

/** The subset of `Storage` the memory uses. */
export interface ListStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = "list-memory:";
const LIST = `${PREFIX}list:`;
const SEEN = `${PREFIX}seen:`;

/**
 * The storage key of one list: the history entry it belongs to, the viewer (an account, "-" logged
 * out, or "*" for a public list) and the list's own key (route-level identity: kind, scope, sort,
 * filters). Two accounts never share a key, so a per-user list can only come back to its owner.
 */
export function listId(entry: string, viewer: ListViewer | typeof PUBLIC_LIST, listKey: string): string {
  return `${LIST}${entry}|${viewer ?? "-"}|${listKey}`;
}

const seenId = (entry: string, viewer: ListViewer) => `${SEEN}${entry}|${viewer ?? "-"}`;

type Stored = { v: unknown; s: number; a?: [number, number] | null; t: number; l: number };

function parse(text: string | null): Stored | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || !("t" in value) || !("s" in value) || !("v" in value)) return null;
    const { v, s, a, t, l } = value as Stored;
    const anchor = Array.isArray(a) && a.length === 2 && a.every((n) => typeof n === "number") ? a : null;
    // A record without its load time (written before it was kept) counts as loaded when it was left.
    return typeof s === "number" && typeof t === "number" ? { v, s, a: anchor, t, l: typeof l === "number" ? l : t } : null;
  } catch {
    return null;
  }
}

function readSeen(text: string | null): { t: number; k: string[] } | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || !("t" in value) || !("k" in value)) return null;
    const { t, k } = value as { t: unknown; k: unknown };
    if (typeof t !== "number" || !Array.isArray(k)) return null;
    return { t, k: k.filter((item): item is string => typeof item === "string") };
  } catch {
    return null;
  }
}

export interface ListMemory {
  /**
   * The list remembered under this id, or null (none, past `keepMs`, unreadable); a stale one is
   * returned too, for the caller to tell (`isStaleList`). The same object until it changes.
   */
  read<T>(id: string): RememberedList<T> | null;
  /** Remembers a list whose first page came at `loadedAt`. Too many pages or too large: forgets it instead. Never throws. */
  write<T>(id: string, value: T, pages: number, scroll: ListScroll, loadedAt: number): void;
  /** Forgets one list. */
  forget(id: string): void;
  /** Forgets every list of one history entry (the entry was reloaded). */
  forgetEntry(entry: string): void;
  /** Has this card already been reported as seen in this history entry? Marks it if not. */
  firstSighting(entry: string, viewer: ListViewer, key: string): boolean;
  /** Forgets every list and sighting (logout). */
  clear(): void;
}

/** The memory over a storage (null: nothing is remembered, every read is null). */
export function createListMemory(storage: ListStorage | null, now: () => number = Date.now): ListMemory {
  // Parsed reads, so the same stored text gives the same object (React's external-store reads need that).
  const parsed = new Map<string, { text: string; list: RememberedList<unknown> }>();

  const keys = (prefix: string): string[] => {
    if (!storage) return [];
    const found: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) found.push(key);
    }
    return found;
  };

  const remove = (key: string) => {
    parsed.delete(key);
    try {
      storage?.removeItem(key);
    } catch {
      // Storage refused: nothing to do.
    }
  };

  /** Expired lists go; then the oldest until at most `keep` are left. */
  const prune = (keep: number) => {
    if (!storage) return;
    const lists = keys(LIST)
      .map((key) => ({ key, savedAt: parse(storage.getItem(key))?.t ?? 0 }))
      .sort((a, b) => b.savedAt - a.savedAt);
    lists.forEach(({ key, savedAt }, index) => {
      if (index >= keep || now() - savedAt > LIST_MEMORY.keepMs) remove(key);
    });
  };

  const store = (key: string, text: string): boolean => {
    if (!storage) return false;
    try {
      storage.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  };

  return {
    read<T>(id: string): RememberedList<T> | null {
      if (!storage) return null;
      let text: string | null;
      try {
        text = storage.getItem(id);
      } catch {
        return null;
      }
      if (text === null) {
        parsed.delete(id);
        return null;
      }
      const cached = parsed.get(id);
      if (cached && cached.text === text) {
        return now() - cached.list.savedAt > LIST_MEMORY.keepMs ? null : (cached.list as RememberedList<T>);
      }
      const stored = parse(text);
      if (!stored || now() - stored.t > LIST_MEMORY.keepMs) return null;
      const anchor = stored.a ? { index: stored.a[0], offset: stored.a[1] } : null;
      const list: RememberedList<unknown> = { value: stored.v, scroll: { y: stored.s, anchor }, savedAt: stored.t, loadedAt: stored.l };
      parsed.set(id, { text, list });
      return list as RememberedList<T>;
    },

    write<T>(id: string, value: T, pages: number, scroll: ListScroll, loadedAt: number) {
      if (!storage) return;
      if (pages > LIST_MEMORY.maxPages) {
        remove(id);
        return;
      }
      let text: string;
      try {
        const a: [number, number] | null = scroll.anchor ? [scroll.anchor.index, Math.round(scroll.anchor.offset)] : null;
        text = JSON.stringify({ v: value, s: Math.max(0, Math.round(scroll.y)), a, t: now(), l: Math.round(loadedAt) } satisfies Stored);
      } catch {
        remove(id);
        return;
      }
      if (text.length > LIST_MEMORY.maxChars) {
        remove(id);
        return;
      }
      // Make room first: this list counts as one of the kept.
      remove(id);
      prune(LIST_MEMORY.maxLists - 1);
      if (store(id, text)) return;
      // Over the storage quota: keep only this one, then give up quietly.
      prune(0);
      if (!store(id, text)) remove(id);
    },

    forget(id: string) {
      remove(id);
    },

    forgetEntry(entry: string) {
      for (const key of keys(`${LIST}${entry}|`)) remove(key);
    },

    firstSighting(entry: string, viewer: ListViewer, key: string): boolean {
      if (!storage) return true;
      const id = seenId(entry, viewer);
      const seen = readSeen(storage.getItem(id))?.k ?? [];
      if (seen.includes(key)) return false;
      seen.push(key);
      // The least recently used entries' sightings go first; within one entry the oldest keys.
      const others = keys(SEEN)
        .filter((other) => other !== id)
        .map((other) => ({ other, at: readSeen(storage.getItem(other))?.t ?? 0 }))
        .sort((a, b) => b.at - a.at);
      for (const { other } of others.slice(LIST_MEMORY.maxSeenEntries - 1)) remove(other);
      if (!store(id, JSON.stringify({ t: now(), k: seen.slice(-LIST_MEMORY.maxSeenKeys) }))) remove(id);
      return true;
    },

    clear() {
      for (const key of keys(PREFIX)) remove(key);
      parsed.clear();
    },
  };
}

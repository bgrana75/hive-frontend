import { createListMemory, type ListMemory } from "@/lib/list-memory";

/**
 * The browser's session history as this site sees it (browser only; every function is safe to call
 * on the server, where it answers "unknown"): which history entry the tab is on, and whether the
 * entry before it is a page of this site. Two things build on it: remembered lists
 * (`useRememberedState`) and the back arrow (`BackLink`).
 *
 * The Navigation API (`window.navigation`: Chrome, Edge, Safari 26.2+, Firefox 147+) gives each
 * entry a key that survives reloads and only lists entries of this origin. Where it is missing, an
 * id is kept in `history.state` instead (the router may drop it when it rewrites the entry; then
 * the list simply starts fresh) and the back arrow only goes back after a client navigation it saw.
 */

type EntryLike = { key: string; index: number; url: string | null };
type NavigationLike = {
  currentEntry: EntryLike | null;
  entries(): EntryLike[];
  traverseTo(key: string): unknown;
};

function navigationApi(): NavigationLike | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { navigation?: NavigationLike }).navigation;
  return api && typeof api.entries === "function" && typeof api.traverseTo === "function" ? api : null;
}

const STATE_KEY = "__hbrEntry";

/**
 * The current history entry's key, or null (on the server; without the Navigation API, an entry
 * not stamped yet). `stamp` gives such an entry an id; only call it so outside rendering.
 */
export function historyEntryKey(stamp = false): string | null {
  if (typeof window === "undefined") return null;
  const key = navigationApi()?.currentEntry?.key;
  if (key) return key;
  const state: unknown = window.history.state;
  const stamped = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[STATE_KEY] : undefined;
  if (typeof stamped === "string") return stamped;
  if (!stamp) return null;
  const fresh = Math.random().toString(36).slice(2);
  try {
    window.history.replaceState({ ...(typeof state === "object" && state !== null ? state : {}), [STATE_KEY]: fresh }, "");
  } catch {
    return null;
  }
  return fresh;
}

// Without the Navigation API: was the current entry reached by a client navigation pushed from
// another page of this site (true), or by a reload, a first load or a traversal (false)?
let pushedFromSite = false;
let lastPath: string | null = null;
let traversing = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    traversing = true;
  });
}

/** Called by the app shell on every route change (pathname and search), with the new location. */
export function noteRouteChange(path: string) {
  if (lastPath !== null && path !== lastPath) pushedFromSite = !traversing;
  lastPath = path;
  traversing = false;
}

/** The address without its hash: entries that differ only by `#comments` are the same page. */
const pageOf = (url: string | null): string | null => {
  if (!url) return null;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin ? parsed.pathname + parsed.search : null;
  } catch {
    return null;
  }
};

/**
 * Goes back to the previous page of this site in this tab, skipping entries of the same page (a
 * `#comments` jump), and returns true; returns false (and does nothing) when there is no such
 * page, or it cannot be known: opened from a link elsewhere, in a new tab, after a reload without
 * the Navigation API. Never leaves the site.
 */
export function goBackWithinSite(back: () => void): boolean {
  if (typeof window === "undefined") return false;
  const api = navigationApi();
  if (api) {
    const current = api.currentEntry;
    if (!current) return false;
    const here = pageOf(current.url);
    // `entries()` holds only this origin's entries, up to the first one from elsewhere.
    const previous = api
      .entries()
      .filter((entry) => entry.index < current.index)
      .reverse()
      .find((entry) => pageOf(entry.url) !== null && pageOf(entry.url) !== here);
    if (!previous) return false;
    if (previous.index === current.index - 1) back();
    else api.traverseTo(previous.key);
    return true;
  }
  if (!pushedFromSite) return false;
  back();
  return true;
}

let memory: ListMemory | null = null;

/** The tab's list memory over `sessionStorage` (none on the server or when storage is blocked). */
export function listMemory(): ListMemory {
  if (typeof window === "undefined") return createListMemory(null);
  if (memory) return memory;
  let storage: Storage | null = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  memory = createListMemory(storage);
  return memory;
}

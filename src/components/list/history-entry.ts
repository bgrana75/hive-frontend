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

// ---------------------------------------------------------------------------------------------
// A new page starts at the top. Next.js scrolls only when the new page's top is out of view; when
// the page before was longer, the browser has already clamped the offset to the new (still short,
// streaming) page's end, its top counts as "in view", and the browser's scroll anchoring then
// carries the reader down as the content streams in above the anchor: the page opens at its end.

/** What a route change looks like to the scroll rule (pathnames, without search or hash). */
export type RouteChange = {
  /** The pathname shown before; null on the first page of the document. */
  from: string | null;
  to: string;
  /** The new location's hash (`#comments`): Next.js scrolls to that element itself. */
  hash: string;
  /** Back / forward: the browser or the remembered list puts the reader back. */
  traversal: boolean;
  /** The link asked to keep the scroll (`scroll={false}`: a profile's tab bar, a filter). */
  keepScroll: boolean;
};

/** Does the new page start at the top? Only a link (or push / replace) to another page. */
export function startsAtTop({ from, to, hash, traversal, keepScroll }: RouteChange): boolean {
  return from !== null && from !== to && hash === "" && !traversal && !keepScroll;
}

let keepScrollPath: string | null = null;

/** Called for a navigation that keeps the scroll (`scroll={false}`): `useNavigate`, and tab links marked `data-keep-scroll`. */
export function keepScrollFor(href: string) {
  if (typeof window === "undefined") return;
  try {
    keepScrollPath = new URL(href, window.location.href).pathname;
  } catch {
    keepScrollPath = null;
  }
}

let shownPath: string | null = null;

/**
 * Called by the app shell in a layout effect on every pathname change, in the commit that shows the
 * new page (before it paints and before anything streams in): puts a new page at the top.
 */
export function placeNewPage() {
  const to = window.location.pathname;
  const change: RouteChange = { from: shownPath, to, hash: window.location.hash, traversal: traversing, keepScroll: keepScrollPath === to };
  shownPath = to;
  keepScrollPath = null;
  if (startsAtTop(change) && window.scrollY !== 0) window.scrollTo({ top: 0, behavior: "instant" });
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

// ---------------------------------------------------------------------------------------------
// The same page asked for again: a link to the page the tab is on (the Following tab while on
// Following, the logo on Home). Next.js answers it on the same history entry, so the entry alone
// cannot tell; every remembered list on the page starts over (`useRememberedState`).

let samePageVisits = 0;
const samePageListeners = new Set<() => void>();

/** How many times a link to the current page was followed in this document. */
export function samePageVisitCount(): number {
  return samePageVisits;
}

export function subscribeSamePageVisits(listener: () => void): () => void {
  samePageListeners.add(listener);
  return () => {
    samePageListeners.delete(listener);
  };
}

/** Is this click a plain press on a link to the page the tab is on (not a `#…` jump, not a new tab)? */
export function isSamePageLink(event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target">): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== "_self") || link.hasAttribute("download")) return false;
  const raw = link.getAttribute("href") ?? "";
  if (raw.startsWith("#")) return false;
  const target = new URL(link.href, window.location.href);
  return target.origin === window.location.origin && target.hash === "" && target.pathname + target.search === window.location.pathname + window.location.search;
}

if (typeof window !== "undefined") {
  document.addEventListener(
    "click",
    (event) => {
      // A shared tab link with `scroll={false}` carries `data-keep-scroll` (`NavTab`).
      const keeper = event.target instanceof Element ? event.target.closest("a[data-keep-scroll]") : null;
      if (keeper instanceof HTMLAnchorElement) keepScrollFor(keeper.href);
      if (!isSamePageLink(event)) return;
      samePageVisits += 1;
      for (const listener of samePageListeners) listener();
    },
    { capture: true },
  );
}

// ---------------------------------------------------------------------------------------------

/** Did this document load by a reload (F5, pull to refresh) or a discarded tab coming back? */
function loadedByReload(): boolean {
  try {
    const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (load?.type === "reload") return true;
  } catch {
    // No navigation timing: not a reload as far as we can tell.
  }
  return (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
}

let memory: ListMemory | null = null;

/**
 * The tab's list memory over `sessionStorage` (none on the server or when storage is blocked).
 * A reload asks for the page again: the lists remembered for the reloaded entry (written as the
 * page unloaded) are forgotten when the document starts (`forgetReloadedEntry`), so it shows the
 * server's first page. Other entries keep theirs: back from a reloaded post finds the feed as left.
 */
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

/**
 * At the document's start (this module is loaded by the app shell before the first render): a
 * reload forgets the lists of the entry it reloaded. Exported for tests.
 */
export function forgetReloadedEntry() {
  if (typeof window === "undefined" || !loadedByReload()) return;
  const entry = historyEntryKey();
  if (entry !== null) listMemory().forgetEntry(entry);
}
forgetReloadedEntry();



/**
 * The navigations in flight in this tab: the hrefs pressed (a shared link, `LinkPending`) or pushed
 * (`useNavigate`) whose page has not been shown yet. Read by the shell's progress bar and by
 * `QueryBoundary`, which shows its skeleton at once when the pending href is its own page with
 * another query. A plain external store for `useSyncExternalStore`; browser only.
 */

/** A navigation still unfinished after this long is dropped (its page failed, or was left another way). */
const PENDING_MAX_MS = 15_000;

type Entry = { readonly href: string };

let entries: readonly Entry[] = [];
let hrefs: readonly string[] = [];
const listeners = new Set<() => void>();

function publish(next: readonly Entry[]) {
  entries = next;
  hrefs = next.map((entry) => entry.href);
  for (const listener of listeners) listener();
}

/** Marks `href` pending; call the returned function once its page is shown (or the navigation is dropped). */
export function beginNavigation(href: string): () => void {
  const entry: Entry = { href };
  publish([...entries, entry]);
  const end = () => {
    clearTimeout(timer);
    if (entries.includes(entry)) publish(entries.filter((other) => other !== entry));
  };
  const timer = setTimeout(end, PENDING_MAX_MS);
  return end;
}

/** The URL changed: whatever was pending has been shown (or replaced by another navigation). */
export function settleNavigations(): void {
  if (entries.length > 0) publish([]);
}

export function subscribePendingNavigations(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pendingNavigations(): readonly string[] {
  return hrefs;
}

const NONE: readonly string[] = [];

/** The server render and hydration see no navigation in flight. */
export function noPendingNavigations(): readonly string[] {
  return NONE;
}

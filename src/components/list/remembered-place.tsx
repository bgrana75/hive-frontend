"use client";

import { useRememberedState } from "./use-remembered-state";

const NOTHING = 0;
const ONE_PAGE = () => 1;

/**
 * The place in a list whose pages are in the URL (search results): the same rule as every
 * Load-more list (`useRememberedState`), with nothing to remember but the place. Back / forward to
 * the entry, after a reload or after Next.js dropped the page, lands on the card at the top of the
 * screen; a new visit starts at the top. Render it after the list it belongs to, inside the list's
 * Suspense boundary, so it restores once the cards are there. The memory holds the position only:
 * the history entry already names the URL, so no query or result is written to the tab's storage.
 */
export function RememberedPlace({ listKey }: { listKey: string }) {
  useRememberedState(`place:${listKey}`, NOTHING, { pages: ONE_PAGE });
  return null;
}

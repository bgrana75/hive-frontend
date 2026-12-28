"use client";

import { useCallback, useTransition } from "react";

import { toast } from "@/components/ui/toast";

import type { LoadOutcome } from "./use-auto-load";
import { useRememberedState } from "./use-remembered-state";

/** What a Load-more Server Action answers. */
export type PageResult<P> = { success: boolean; data?: P; error?: string };

/** A failed Load-more answer as auto-loading sees it: over a rate limit (`"rate-limited"`), or failed. */
export function loadOutcomeOf(result: { success: boolean; error?: string }): LoadOutcome {
  return result.success ? "loaded" : result.error === "rate-limited" ? "rate-limited" : "failed";
}

export type PagedListOptions<P> = {
  /** The list within its page: kind, scope, sort, filters (see `useRememberedState`). */
  listKey: string;
  /** The first page, rendered on the server. */
  initialPage: P;
  /** The page's cursor to the next one, null at the end. */
  nextCursor: (page: P) => string | null;
  /** Reads the page after `cursor`. */
  load: (cursor: string) => Promise<PageResult<P>>;
  /** The toast when a page fails to load. */
  errorMessage: string;
  /** A per-user list: remembered for its account only. */
  personal?: boolean;
};

/**
 * A Load-more list's pages: the first from the server, the rest through `load`, kept in the one
 * remembered list state (`useRememberedState`), so going back to the page brings back every page
 * loaded and the scroll position, and a new visit starts over. A failed page shows `errorMessage`.
 * `restored`: the pages shown came back from memory; `startOverWith(page)` starts the list over with a
 * fresh first page (`useFreshList`); `appendAfter(cursor, page)` adds a page the server streamed in.
 */
export function usePagedList<P>({ listKey, initialPage, nextCursor: cursorOf, load, errorMessage, personal }: PagedListOptions<P>) {
  const [pages, setPages, { restored }] = useRememberedState<P[]>(listKey, [initialPage], { personal, pages: (shown) => shown.length });
  const [loading, startLoading] = useTransition();
  const nextCursor = cursorOf(pages[pages.length - 1]);

  // Resolves once the page is in (or not): what auto-loading needs to go on or stop (`LoadMore`).
  const loadMore = (): Promise<LoadOutcome> => {
    if (nextCursor === null) return Promise.resolve("loaded");
    return new Promise((resolve) => {
      startLoading(async () => {
        const result = await load(nextCursor).catch((): PageResult<P> => ({ success: false }));
        const page = result.data;
        if (result.success && page) {
          setPages((current) => [...current, page]);
          resolve("loaded");
          return;
        }
        toast.error(errorMessage);
        resolve(loadOutcomeOf(result));
      });
    });
  };

  // A first page the server just gave (the "New posts" pill, pull to refresh) replaces every page.
  const startOverWith = useCallback((page: P) => setPages([page], { fresh: true }), [setPages]);

  // A page the server streamed in after the first (`after`: the cursor it was read for), added
  // as if Load more had read it; ignored when the list has already moved past that cursor.
  const appendAfter = useCallback(
    (after: string, page: P) => setPages((current) => (cursorOf(current[current.length - 1]) === after ? [...current, page] : current)),
    // `cursorOf` is a pure accessor of the page shape; a new function each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setPages],
  );

  return { pages, loading, done: nextCursor === null, loadMore, restored, startOverWith, appendAfter };
}

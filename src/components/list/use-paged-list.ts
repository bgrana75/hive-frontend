"use client";

import { useCallback, useTransition } from "react";

import { toast } from "@/components/ui/toast";

import { useRememberedState } from "./use-remembered-state";

/** What a Load-more Server Action answers. */
export type PageResult<P> = { success: boolean; data?: P };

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
 * fresh first page (`useFreshList`).
 */
export function usePagedList<P>({ listKey, initialPage, nextCursor: cursorOf, load, errorMessage, personal }: PagedListOptions<P>) {
  const [pages, setPages, { restored }] = useRememberedState<P[]>(listKey, [initialPage], { personal, pages: (shown) => shown.length });
  const [loading, startLoading] = useTransition();
  const nextCursor = cursorOf(pages[pages.length - 1]);

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = await load(nextCursor);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(errorMessage);
    });
  };

  // A first page the server just gave (the "New posts" pill, pull to refresh) replaces every page.
  const startOverWith = useCallback((page: P) => setPages([page], { fresh: true }), [setPages]);

  return { pages, loading, done: nextCursor === null, loadMore, restored, startOverWith };
}

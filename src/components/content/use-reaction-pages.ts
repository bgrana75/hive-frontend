"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** One page as a list's loader returns it; `extra` comes with the first page (a count, the viewer's own row). */
export interface ReactionPage<T, E> {
  items: T[];
  next: string | null;
  /** The server's time, the reference for "5m ago". */
  asOf: string;
  extra: E | null;
}

/** A list answer older than this is read again when the list is opened again. */
const STALE_AFTER_MS = 60_000;

interface State<T, S, E> {
  sort: S;
  status: "idle" | "loading" | "ready" | "error";
  items: T[];
  next: string | null;
  extra: E | null;
  asOf: string;
  loadingMore: boolean;
  loadedAt: number;
}

/**
 * The paging behind a "who did it" list (who voted, who liked), loaded only while it is open
 * (never with the page): the first page, then "Show more" pages after the keyset cursor; switching
 * the sort starts over. Loads when the list opens, again on a later opening once the answer is
 * stale, and after an error only on "Try again" (never on its own). A late answer for an older
 * request is dropped. `load` returns null when the read failed.
 */
export function useReactionPages<T, S extends string, E>(open: boolean, initialSort: S, load: (sort: S, cursor: string | null) => Promise<ReactionPage<T, E> | null>) {
  const [state, setState] = useState<State<T, S, E>>({ sort: initialSort, status: "idle", items: [], next: null, extra: null, asOf: "", loadingMore: false, loadedAt: 0 });
  const request = useRef(0);
  const loader = useRef(load);
  const latest = useRef(state);
  useEffect(() => {
    loader.current = load;
    latest.current = state;
  });

  const loadFirst = useCallback(async (sort: S) => {
    const id = ++request.current;
    setState((current) => ({ ...current, sort, status: "loading", items: [], next: null, loadingMore: false }));
    const page = await loader.current(sort, null).catch(() => null);
    if (id !== request.current) return;
    if (!page) return setState((current) => ({ ...current, status: "error" }));
    setState((current) => ({ ...current, status: "ready", items: page.items, next: page.next, extra: page.extra ?? current.extra, asOf: page.asOf, loadedAt: Date.now() }));
  }, []);

  useEffect(() => {
    if (!open) return;
    const { status, loadedAt, sort } = latest.current;
    if (status === "loading" || (status === "ready" && Date.now() - loadedAt < STALE_AFTER_MS)) return;
    const timer = setTimeout(() => void loadFirst(sort), 0);
    return () => clearTimeout(timer);
  }, [open, loadFirst]);

  const more = async () => {
    const { sort, next, loadingMore } = latest.current;
    if (!next || loadingMore) return;
    const id = ++request.current;
    setState((current) => ({ ...current, loadingMore: true }));
    const page = await loader.current(sort, next).catch(() => null);
    if (id !== request.current) return;
    if (!page) return setState((current) => ({ ...current, loadingMore: false }));
    setState((current) => ({ ...current, items: [...current.items, ...page.items], next: page.next, loadingMore: false }));
  };

  return {
    sort: state.sort,
    status: state.status === "idle" ? ("loading" as const) : state.status,
    items: state.items,
    extra: state.extra,
    hasMore: state.next !== null,
    loadingMore: state.loadingMore,
    reference: state.asOf || new Date(0).toISOString(),
    setSort: (sort: S) => void loadFirst(sort),
    more: () => void more(),
    retry: () => void loadFirst(latest.current.sort),
  };
}

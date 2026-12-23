"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { pinVoter, type Voter, type VoterSort, type VotersSummary } from "@/domain/vote/vote";
import { loadVoters } from "@/domain/vote/vote.actions";

/** A list answer older than this is read again when the list is opened again. */
const STALE_AFTER_MS = 60_000;

interface VotersState {
  sort: VoterSort;
  status: "idle" | "loading" | "ready" | "error";
  voters: Voter[];
  next: string | null;
  summary: VotersSummary | null;
  mine: Voter | null;
  asOf: string;
  loadingMore: boolean;
  loadedAt: number;
}

const INITIAL: VotersState = { sort: "value", status: "idle", voters: [], next: null, summary: null, mine: null, asOf: "", loadingMore: false, loadedAt: 0 };

/**
 * The voters list of one item, loaded only while it is open (never with the page): the first page
 * with the count and the viewer's own vote, then "Show more" pages; switching the sort starts over.
 * A late answer for an older request is dropped.
 */
export function useVoters(target: { author: string; permlink: string }, open: boolean) {
  const { author, permlink } = target;
  const [state, setState] = useState<VotersState>(INITIAL);
  const request = useRef(0);

  const loadFirst = useCallback(
    async (sort: VoterSort) => {
      const id = ++request.current;
      setState((current) => ({ ...current, sort, status: "loading", voters: [], next: null, loadingMore: false }));
      const result = await loadVoters({ author, permlink, sort, cursor: null }).catch(() => null);
      if (id !== request.current) return;
      if (!result?.success) return setState((current) => ({ ...current, status: "error" }));
      const { voters, next, summary, mine, asOf } = result.data;
      setState((current) => ({ ...current, status: "ready", voters, next, summary: summary ?? current.summary, mine, asOf, loadedAt: Date.now() }));
    },
    [author, permlink],
  );

  // Loads when the list opens (and again on a later opening once the answer is stale, or after an
  // error); never on its own while open, so a failure waits for "Try again".
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  useEffect(() => {
    if (!open) return;
    const { status, loadedAt, sort } = latest.current;
    if (status === "loading" || (status === "ready" && Date.now() - loadedAt < STALE_AFTER_MS)) return;
    const timer = setTimeout(() => void loadFirst(sort), 0);
    return () => clearTimeout(timer);
  }, [open, loadFirst]);

  const more = async () => {
    if (!state.next || state.loadingMore) return;
    const id = ++request.current;
    const { sort, next } = state;
    setState((current) => ({ ...current, loadingMore: true }));
    const result = await loadVoters({ author, permlink, sort, cursor: next }).catch(() => null);
    if (id !== request.current) return;
    if (!result?.success) return setState((current) => ({ ...current, loadingMore: false }));
    setState((current) => ({ ...current, voters: [...current.voters, ...result.data.voters], next: result.data.next, loadingMore: false }));
  };

  return {
    sort: state.sort,
    status: state.status === "idle" ? ("loading" as const) : state.status,
    voters: pinVoter(state.voters, state.mine),
    summary: state.summary,
    hasMore: state.next !== null,
    loadingMore: state.loadingMore,
    reference: state.asOf || new Date(0).toISOString(),
    setSort: (sort: VoterSort) => void loadFirst(sort),
    more: () => void more(),
    retry: () => void loadFirst(state.sort),
  };
}

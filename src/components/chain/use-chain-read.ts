"use client";

import { useCallback, useEffect, useState } from "react";

/** A read the reader's browser makes from public Hive API nodes (src/client-chain), as a view sees it. */
export type ChainRead<T> =
  | { status: "loading" }
  | { status: "found"; value: T }
  /** The nodes answered: it does not exist. */
  | { status: "missing" }
  /** No node answered (or the answer did not parse): the view offers "Try again". */
  | { status: "failed" };

/**
 * Runs `read` after the first paint (the server's HTML and the first render show the loading state,
 * so hydration matches), again when `key` changes, and on `retry`. `read` resolves to null for
 * "does not exist" and rejects when no node answered.
 */
export function useChainRead<T>(key: string, read: () => Promise<T | null>): ChainRead<T> & { retry: () => void } {
  const [state, setState] = useState<{ key: string; attempt: number; read: ChainRead<T> }>({ key, attempt: 0, read: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);
  const current = state.key === key && state.attempt === attempt ? state.read : ({ status: "loading" } as const);

  useEffect(() => {
    let live = true;
    read().then(
      (value) => live && setState({ key, attempt, read: value === null ? { status: "missing" } : { status: "found", value } }),
      () => live && setState({ key, attempt, read: { status: "failed" } }),
    );
    return () => {
      live = false;
    };
    // `read` is a new function each render; the key names what it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...current, retry };
}

import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The abort signal of the read a caller is still waiting for, carried through async calls so the
 * gateways honour it without every data access function passing it along. `readWithFallback`
 * (src/server/hafsql/fallback.ts) runs its HafSQL reader under a signal that aborts when the
 * read's budget runs out, and its Hive API reader under one that aborts at the fallback deadline.
 * The HafSQL client then stops retrying and stops waiting for a pool connection, and the Hive RPC
 * client stops its call: abandoned work does not pile up behind a slow source
 * (docs/HAFSQL_NOTES.md §16 "Outage bounds").
 */
const storage = new AsyncLocalStorage<AbortSignal>();

/** Runs `run` under `signal`, combined with the signal already in force (a read inside another read). */
export function withReadSignal<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  const outer = storage.getStore();
  return storage.run(outer ? AbortSignal.any([outer, signal]) : signal, run);
}

/** The signal of the read in progress, if any. */
export const currentReadSignal = (): AbortSignal | undefined => storage.getStore();

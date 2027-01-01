import "server-only";

import { AsyncResource } from "node:async_hooks";

import { singleton } from "@/server/singleton";

/**
 * Runs `run` outside every request's async context, for gateway I/O that outlives the call:
 * pooled connections (the Hive API's keep-alive sockets, HafSQL's pool) and timers.
 *
 * Every timer and socket created during a request keeps that request's AsyncLocalStorage stores
 * (Next.js's request store, and through it the request's render) for as long as it lives. A
 * keep-alive socket outlives its request by minutes and is reused by later ones; an 8 s timeout
 * outlives a call that took 0.5 s. Under load that kept dozens of finished requests in memory
 * beyond the ones being rendered (2027-01-01 incident, docs/HAFSQL_NOTES.md §16 "Overload").
 * Created here, they carry no request context. Callers pass anything the I/O needs (an abort
 * signal) explicitly; `await` on the result resumes in the caller's own context as usual.
 *
 * The scope is made once, outside any request: src/instrumentation.ts calls `prepareDetachedScope`
 * at startup (jobs have no request context, so making it on first use there is as good).
 */
const scope = () => singleton("detached-scope", () => new AsyncResource("gateway-io"));

export const prepareDetachedScope = (): void => void scope();

export function detached<T>(run: () => T): T {
  return scope().runInAsyncScope(run);
}

/**
 * Whether Node runs AsyncLocalStorage on AsyncContextFrame: the default from Node 24, behind
 * `--experimental-async-context-frame` on Node 22 and 23. Pure: the caller passes the process facts.
 *
 * Without it, Node stores the current AsyncLocalStorage values on every promise and other async
 * resource made while they are set. Next.js keeps a request's whole render (its request and cache
 * stores, resume data cache, streams) in those values, so any promise from a render that something
 * longer-lived still holds (Next.js's cache entries and dedupe maps, a shared read) keeps that render
 * in memory, and through its stores the renders it shares with. Measured 2027-01-01 on Node 22.24
 * (docs/HAFSQL_NOTES.md §16 "Overload"): after 180 s of distinct page loads and a forced GC, 1,385
 * AbortControllers and 2,461 ReadableStreams stayed alive without it, 4 and 28 with it.
 */
export function usesAsyncContextFrame(nodeVersion: string, flags: readonly string[]): boolean {
  if (flags.includes("--no-async-context-frame")) return false;
  const major = Number(/^v?(\d+)/.exec(nodeVersion)?.[1] ?? 0);
  return major >= 24 || flags.includes("--experimental-async-context-frame");
}

/** The flags a Node process runs with: its command line's and NODE_OPTIONS'. */
export const nodeFlags = (execArgv: readonly string[], nodeOptions: string | undefined): string[] => [
  ...execArgv,
  ...(nodeOptions ?? "").split(/\s+/).filter(Boolean),
];

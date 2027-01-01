/**
 * Runs once when the Next.js server starts, before it handles requests: puts admission control in
 * front of the process's HTTP server (src/server/admission.ts), so a burst of uncached page loads
 * waits or is refused instead of filling the heap; makes the empty async scope gateway I/O runs in
 * (src/server/detached.ts), before any request exists; and says so loudly when Node runs without
 * AsyncContextFrame, under which finished renders stay in memory (src/server/async-context.ts).
 * `NEXT_RUNTIME` is inlined by Next.js, so the edge build leaves the Node-only imports out
 * (node_modules/next/dist/docs, instrumentation.md); NODE_OPTIONS is read here for the same check.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ installAdmission }, { prepareDetachedScope }, { nodeFlags, usesAsyncContextFrame }, { createLogger }] = await Promise.all([
    import("@/server/admission"),
    import("@/server/detached"),
    import("@/server/async-context"),
    import("@/server/logger"),
  ]);
  prepareDetachedScope();
  installAdmission();
  if (!usesAsyncContextFrame(process.version, nodeFlags(process.execArgv, process.env.NODE_OPTIONS))) {
    createLogger("startup").error(
      `Node ${process.version} runs AsyncLocalStorage without AsyncContextFrame: finished renders stay in memory under load. Start with --experimental-async-context-frame (Node 22/23) or use Node 24 (docs/HAFSQL_NOTES.md §16 "Overload").`,
    );
  }
}

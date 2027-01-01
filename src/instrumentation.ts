/**
 * Runs once when the Next.js server starts, before it handles requests: on the Node.js runtime,
 * `startWebProcess` (src/server/startup.ts). Everything Node-only lives behind that import:
 * `NEXT_RUNTIME` is inlined by Next.js, so the edge build leaves it out (node_modules/next/dist/docs,
 * instrumentation.md). NODE_OPTIONS is read here, the one file outside src/config allowed to.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startWebProcess } = await import("@/server/startup");
  startWebProcess(process.env.NODE_OPTIONS);
}

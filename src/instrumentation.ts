/**
 * Runs once when the Next.js server starts, before it handles requests: puts admission control in
 * front of the process's HTTP server (src/server/admission.ts), so a burst of uncached page loads
 * waits or is refused instead of filling the heap. `NEXT_RUNTIME` is inlined by Next.js, so the
 * edge build leaves the Node-only import out (node_modules/next/dist/docs, instrumentation.md).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { installAdmission } = await import("@/server/admission");
  installAdmission();
}

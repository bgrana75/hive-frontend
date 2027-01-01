import "server-only";

import { installAdmission } from "@/server/admission";
import { nodeFlags, usesAsyncContextFrame } from "@/server/async-context";
import { prepareDetachedScope } from "@/server/detached";
import { hiveRpc } from "@/server/hive-rpc";
import { createLogger } from "@/server/logger";

/**
 * What the web process does once at startup, before it serves a request (called from
 * src/instrumentation.ts on the Node.js runtime only):
 *
 * - makes the empty async scope gateway I/O runs in (src/server/detached.ts) outside any request;
 * - puts admission control in front of the HTTP server (src/server/admission.ts), which also tells
 *   the gateways who each request is for (src/server/request-access.ts) and sheds anonymous page
 *   loads while the Hive API budget is spent;
 * - says so loudly when Node runs without AsyncContextFrame (src/server/async-context.ts).
 */
export function startWebProcess(nodeOptions: string | undefined): void {
  prepareDetachedScope();
  installAdmission(undefined, undefined, { overloaded: () => hiveRpc.saturated() });
  if (!usesAsyncContextFrame(process.version, nodeFlags(process.execArgv, nodeOptions))) {
    createLogger("startup").error(
      `Node ${process.version} runs AsyncLocalStorage without AsyncContextFrame: finished renders stay in memory under load. Start with --experimental-async-context-frame (Node 22/23) or use Node 24 (docs/HAFSQL_NOTES.md §16 "Overload").`,
    );
  }
}

import { connection } from "next/server";

import { buildId } from "@/config/build-id";
import { env } from "@/config/env";
import { serviceWorkerSource, workerConfig } from "@/lib/pwa/service-worker";

/**
 * The service worker (`/sw.js`, docs/PWA.md §3). Read at request time, never prerendered: the kill
 * switch `SERVICE_WORKER_ENABLED` takes effect on a restart, without a rebuild. The build id makes
 * every deploy's worker byte-different, so browsers install it. Browsers and the CDN must not cache
 * it: `Cache-Control: no-cache` here, and the registration's `updateViaCache: "none"`.
 */
export async function GET() {
  await connection();
  return new Response(serviceWorkerSource(workerConfig(buildId()), env.SERVICE_WORKER_ENABLED), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}

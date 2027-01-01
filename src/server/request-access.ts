import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { env } from "@/config/env";
import type { HiveRpcShare } from "@/server/hive-rpc/client";
import { singleton } from "@/server/singleton";

/**
 * Who the current HTTP request is for, as far as the gateways need to know: whether it carries a
 * session cookie (a signed-in reader). Set once per request where it enters the process
 * (`installAdmission`, src/server/admission.ts) and read by the gateways, never by pages.
 *
 * The cookie is only looked at, not verified: a forged one gains nothing but HafSQL reads, which the
 * gateway's own queries-per-second budget still bounds. Outside a request (the ingest job, the
 * build) there is no value: such code is not request-time traffic.
 */
export interface RequestAccess {
  signedIn: boolean;
  /** Our own health check (/api/health): it must see HafSQL whoever calls it (the deploy script does). */
  healthCheck?: boolean;
  /** Inside the proxy's existence check (src/domain/existence): it has its own share of the Hive API budget. */
  existenceCheck?: boolean;
}

// One instance for every bundle of the process (the server entry, the proxy, the app).
const storage = singleton("request-access", () => new AsyncLocalStorage<RequestAccess>());

export function withRequestAccess<T>(access: RequestAccess, run: () => T): T {
  return storage.run(access, run);
}

/** The current request's access, or undefined outside an HTTP request. */
export const currentRequestAccess = (): RequestAccess | undefined => storage.getStore();

/** Runs the proxy's existence lookup marked as such (its Hive API calls use the existence share). */
export function withExistenceCheck<T>(run: () => T): T {
  const access = storage.getStore();
  return access ? storage.run({ ...access, existenceCheck: true }, run) : run();
}

/**
 * Whose share of the Hive API budget a call uses (docs/HAFSQL_NOTES.md §16 "Hive API nodes"):
 * anonymous page reads (the crawl) have the smallest, the proxy's existence checks for anonymous
 * requests the next, and signed-in readers, the health check and jobs only the global budget. The ONE rule.
 */
export function hiveRpcShareOf(access: RequestAccess | undefined = currentRequestAccess()): HiveRpcShare {
  if (access === undefined || access.signedIn || access.healthCheck === true) return "priority";
  return access.existenceCheck === true ? "anonymous-check" : "anonymous-page";
}

/**
 * Whether the current code may query HafSQL (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL"): always outside
 * a request; inside one, only for a signed-in reader or the health check while HAFSQL_SIGNED_IN_ONLY is on. The ONE rule;
 * the HafSQL gateway and the fallback reader ask it.
 */
export function hafsqlAllowed(access: RequestAccess | undefined = currentRequestAccess(), signedInOnly: boolean = env.HAFSQL_SIGNED_IN_ONLY): boolean {
  return access === undefined || access.signedIn || access.healthCheck === true || !signedInOnly;
}

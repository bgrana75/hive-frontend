import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { env } from "@/config/env";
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
}

// One instance for every bundle of the process (the server entry, the proxy, the app).
const storage = singleton("request-access", () => new AsyncLocalStorage<RequestAccess>());

export function withRequestAccess<T>(access: RequestAccess, run: () => T): T {
  return storage.run(access, run);
}

/** The current request's access, or undefined outside an HTTP request. */
export const currentRequestAccess = (): RequestAccess | undefined => storage.getStore();

/**
 * Whether the current code may query HafSQL (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL"): always outside
 * a request; inside one, only for a signed-in reader or the health check while HAFSQL_SIGNED_IN_ONLY is on. The ONE rule;
 * the HafSQL gateway and the fallback reader ask it.
 */
export function hafsqlAllowed(access: RequestAccess | undefined = currentRequestAccess(), signedInOnly: boolean = env.HAFSQL_SIGNED_IN_ONLY): boolean {
  return access === undefined || access.signedIn || access.healthCheck === true || !signedInOnly;
}

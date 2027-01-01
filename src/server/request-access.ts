import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { env } from "@/config/env";
import type { ChainReadStats, PageServeCounts, PageServeStats, ReaderClass } from "@/domain/system/system";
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
  /** A search engine verified by reverse and forward DNS (set by the proxy): its own small Hive API share. */
  crawler?: boolean;
  /**
   * An anonymous reader's post, snap or profile page while BROWSER_CHAIN_READS is on (set by the
   * proxy): its chain data comes from the reader's browser, so the server makes no chain read for it
   * (the gateways refuse at once: HafSQL "reserved", the Hive API "not tried"). docs/HAFSQL_NOTES.md §20.
   */
  browserReads?: boolean;
}

// One instance for every bundle of the process (the server entry, the proxy, the app).
const storage = singleton("request-access", () => new AsyncLocalStorage<RequestAccess>());

export function withRequestAccess<T>(access: RequestAccess, run: () => T): T {
  return storage.run(access, run);
}

/** The current request's access, or undefined outside an HTTP request. */
export const currentRequestAccess = (): RequestAccess | undefined => storage.getStore();

/**
 * Adds what the proxy learned about the request (a verified crawler, a page read in the browser) to
 * its access, for the rest of the request (the page render runs in the same request context).
 */
export function markRequestAccess(patch: Pick<RequestAccess, "crawler" | "browserReads">): void {
  const access = storage.getStore();
  if (access) Object.assign(access, patch);
}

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
  if (access.browserReads === true) return "browser";
  if (access.crawler === true) return "crawler";
  return access.existenceCheck === true ? "anonymous-check" : "anonymous-page";
}

/**
 * Whether the current code may query HafSQL (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL"): always outside
 * a request; inside one, only for a signed-in reader or the health check while HAFSQL_SIGNED_IN_ONLY is on. The ONE rule;
 * the HafSQL gateway and the fallback reader ask it.
 */
export function hafsqlAllowed(access: RequestAccess | undefined = currentRequestAccess(), signedInOnly: boolean = env.HAFSQL_SIGNED_IN_ONLY): boolean {
  if (access === undefined || access.signedIn || access.healthCheck === true) return true;
  return access.browserReads !== true && !signedInOnly;
}

export function readerClassOf(access: RequestAccess | undefined = currentRequestAccess()): ReaderClass {
  if (access === undefined) return "job";
  if (access.signedIn || access.healthCheck === true) return "signed-in";
  return access.crawler === true ? "crawler" : "anonymous";
}

const emptyReads = () => ({ hafsql: 0, hiveApi: 0, hiveApiByRead: {} as Record<string, number> });
const chainReads = singleton<ChainReadStats>("chain-reads", () => ({ "signed-in": emptyReads(), crawler: emptyReads(), anonymous: emptyReads(), job: emptyReads() }));

/** At most this many distinct Hive API reads are named per reader class; the rest count as `other`. */
const MAX_NAMED_READS = 64;

/**
 * Counts one chain read the server makes (a HafSQL query, or a Hive API call it tries, named by its
 * method and where it was made: `existence` for the proxy's existence check, else `page`), by reader class.
 */
export function countChainRead(gateway: "hafsql" | "hiveApi", access: RequestAccess | undefined = currentRequestAccess(), method?: string): void {
  const counts = chainReads[readerClassOf(access)];
  counts[gateway] += 1;
  if (gateway !== "hiveApi" || method === undefined) return;
  const named = `${access?.existenceCheck === true ? "existence" : "page"} ${method}`;
  const key = named in counts.hiveApiByRead || Object.keys(counts.hiveApiByRead).length < MAX_NAMED_READS ? named : "other";
  counts.hiveApiByRead[key] = (counts.hiveApiByRead[key] ?? 0) + 1;
}

/** The server's chain reads since the process started, by reader class (/api/health). */
export const chainReadStats = (): ChainReadStats =>
  Object.fromEntries(
    Object.entries(chainReads).map(([reader, counts]) => [reader, { ...counts, hiveApiByRead: { ...counts.hiveApiByRead } }]),
  ) as ChainReadStats;

const emptyServed = (): PageServeCounts => ({ shell: 0, browserView: 0, server: { "signed-in": 0, crawler: 0, anonymous: 0 } });
const pagesServed = singleton<PageServeStats>("pages-served-by-kind", () => ({ post: emptyServed(), account: emptyServed() }));

/**
 * Counts one GET of a post, snap or profile URL (the proxy, once per request: page loads, client
 * navigations, prefetches and bots alike): the shell, a page rendered with the browser view (marked,
 * no server chain read), or a server page by requester.
 */
export function countPageServed(kind: keyof PageServeStats, how: "shell" | "browser-view" | Exclude<ReaderClass, "job">): void {
  const counts = pagesServed[kind];
  if (how === "shell") counts.shell += 1;
  else if (how === "browser-view") counts.browserView += 1;
  else counts.server[how] += 1;
}

export const pageServeStats = (): PageServeStats => ({
  post: { ...pagesServed.post, server: { ...pagesServed.post.server } },
  account: { ...pagesServed.account, server: { ...pagesServed.account.server } },
});

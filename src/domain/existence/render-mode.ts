import type { RouteTarget } from "./existence";

/**
 * Who gets what on a post or snap page (docs/SEO.md "Who gets what", docs/HAFSQL_NOTES.md §20). Pure:
 * the proxy gathers the facts and applies the answer.
 *
 * - signed-in readers: the page as the server renders it (HafSQL, then the Hive API);
 * - verified search engines: the same, with their own small share of the Hive API budget;
 * - a page our mirror holds: rendered from it, as before;
 * - everyone else ("anonymous") on a page the mirror does not hold, while BROWSER_CHAIN_READS is on:
 *   the server makes no chain read. A page load gets the light shell; a client navigation or
 *   prefetch gets the page, which renders the same browser view. The reader's browser reads the page
 *   from public Hive API nodes and decides "not found" itself.
 */

export type RequesterClass = "signed-in" | "crawler" | "anonymous";

export type RenderMode = "server" | "shell";

/**
 * The shell routes (under `/<locale>`), fully static: the proxy rewrites a page load to them, with
 * noindex and the page's canonical URL in a Link header. The browser view reads the address bar.
 */
export const SHELL_PATHS = { post: "/chain-view/post" } as const;

/** The pages whose chain data an anonymous reader's browser may read. */
export const isBrowserReadTarget = (target: RouteTarget | null): target is Extract<RouteTarget, { kind: "post" }> => target?.kind === "post";

export interface RenderFacts {
  /** BROWSER_CHAIN_READS. */
  enabled: boolean;
  requester: RequesterClass;
  target: RouteTarget | null;
  /** GET or HEAD (a Server Action's POST is never marked). */
  read: boolean;
}

/** Whether a request may be left to the reader's browser at all (before the mirror is asked). */
export const mayReadInBrowser = ({ enabled, requester, target, read }: RenderFacts): boolean =>
  enabled && read && requester === "anonymous" && isBrowserReadTarget(target);

/** Whether the server leaves this request's chain reads to the reader's browser (the gateways then refuse any at once). */
export const readsInBrowser = (facts: RenderFacts & { mirrored: boolean }): boolean => mayReadInBrowser(facts) && !facts.mirrored;

/** "shell" for a page load the browser reads; else "server" (client navigations and prefetches render the page, which shows the browser view). */
export const renderModeOf = (facts: RenderFacts & { document: boolean; mirrored: boolean }): RenderMode =>
  facts.document && readsInBrowser(facts) ? "shell" : "server";

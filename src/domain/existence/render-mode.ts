import type { RouteTarget } from "./existence";

/**
 * Who gets what on a post, snap or profile page (docs/SEO.md "Who gets what", docs/HAFSQL_NOTES.md
 * §20). Pure: the proxy gathers the facts and applies the answer.
 *
 * - signed-in readers: the page as the server renders it (HafSQL, then the Hive API);
 * - verified search engines: the same, with their own small share of the Hive API budget;
 * - a post or snap our mirror holds: rendered from it, as before;
 * - everyone else ("anonymous"), while BROWSER_CHAIN_READS is on: the server makes no chain read.
 *   A post the mirror does not hold, or a profile whose author has nothing in the mirror, is the
 *   light shell on a page load; the browser reads it from public Hive API nodes and decides "not
 *   found" itself. A profile the mirror knows is the server page with its lists from the mirror and
 *   its header read by the browser. Client navigations and prefetches render the page, which shows
 *   the same browser views.
 */

export type RequesterClass = "signed-in" | "crawler" | "anonymous";

export type RenderMode = "server" | "shell";

/**
 * The shell routes (under `/<locale>`), fully static: the proxy rewrites a page load to them, with
 * noindex and the page's canonical URL in a Link header. The browser view reads the address bar.
 */
export const SHELL_PATHS = { post: "/chain-view/post", account: "/chain-view/account" } as const;

/**
 * Profile sections whose data the browser reads for an anonymous reader (the header; the posts and
 * snaps lists come from the mirror). The others (comments, likes, communities, wallet, follower
 * lists) keep the server's anonymous share of the Hive API.
 */
const BROWSER_READ_SECTIONS: readonly (string | undefined)[] = [undefined, "snaps"];

/** The pages whose chain data an anonymous reader's browser may read. */
export function isBrowserReadTarget(target: RouteTarget | null): target is Extract<RouteTarget, { kind: "post" | "account" }> {
  if (target?.kind === "post") return true;
  return target?.kind === "account" && BROWSER_READ_SECTIONS.includes(target.section);
}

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

/**
 * Whether the server leaves this request's chain reads to the reader's browser (the gateways then
 * refuse any at once): a post or snap the mirror does not hold, any profile page of the browser's sections.
 */
export const readsInBrowser = (facts: RenderFacts & { mirrored: boolean }): boolean =>
  mayReadInBrowser(facts) && (facts.target?.kind === "account" || !facts.mirrored);

/**
 * "shell" for a page load the browser reads whose page the mirror does not hold (a profile: its main
 * page only); else "server" (client navigations and prefetches render the page, which shows the browser view).
 */
export function renderModeOf(facts: RenderFacts & { document: boolean; mirrored: boolean }): RenderMode {
  if (!facts.document || facts.mirrored || !readsInBrowser(facts)) return "server";
  return facts.target?.kind === "post" || (facts.target?.kind === "account" && facts.target.section === undefined) ? "shell" : "server";
}

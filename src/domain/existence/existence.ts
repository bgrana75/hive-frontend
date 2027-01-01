/**
 * Does the page a URL names exist? The pure half: which entity a public URL points at, and what its
 * form alone already says. The proxy uses it to answer an unknown post, account, community or topic
 * with a real 404 status before the page's static shell starts the response (a status cannot change
 * once streaming has begun; Next.js docs `file-conventions/loading.md` "Status codes"). The pages
 * keep their own not-found checks for every request the proxy lets through.
 *
 * Imports only pure modules, so the proxy bundle stays small.
 */

import { decodeSegment } from "@/config/routes";
import { isAccountName, isCommunityName, isPermlink } from "@/domain/content/hive-identifiers";
import { communityOf, topicOf } from "@/domain/content/content";
import { PROFILE_SEGMENTS } from "@/domain/user/profile-tabs";

/** The entity a public URL is the page of. */
export type RouteTarget =
  | { kind: "post"; author: string; permlink: string }
  /** `section`: a profile tab or list (`/@alice/snaps`); absent for the profile itself (its Posts tab). */
  | { kind: "account"; name: string; section?: string }
  | { kind: "community"; name: string }
  | { kind: "topic"; tag: string };

export type MissingKind = RouteTarget["kind"];

export const MISSING_KINDS: readonly MissingKind[] = ["post", "account", "community", "topic"];

export const isMissingKind = (value: string | null | undefined): value is MissingKind =>
  value != null && (MISSING_KINDS as readonly string[]).includes(value);

/**
 * The request header the proxy sets on a not-found rewrite, read by the root not-found page to show
 * the notice for that kind (`MissingPage`). Set by the proxy only: a header the browser sends is
 * replaced, and an unknown value shows the generic notice.
 */
export const MISSING_HEADER = "x-hivebr-missing";

/**
 * Where the proxy rewrites a missing target: a path no route matches, so Next.js answers with the
 * root not-found page and a 404 status. Underscore folders are private in the App Router, so no
 * route can ever take this path.
 */
export const MISSING_PATH = "/_missing";

/**
 * Whether a rewrite from the proxy can stay inside this server. Next.js treats a rewrite as
 * internal only when its origin equals the URL the router built for the request, whose host is the
 * one `next start -H` was given. Every URL the proxy sees or returns is a NextURL, which renames a
 * loopback IP (127.x.x.x, [::1]) to `localhost`, so with `-H 127.0.0.1` no rewrite can match: Next.js
 * proxies it over the network instead, to `https://localhost:<port>` behind a TLS-terminating reverse
 * proxy (X-Forwarded-Proto), and the request fails with 500. `-H localhost`, `-H 0.0.0.0` or no `-H`
 * are fine. `serverOrigin` is the origin `next start` set for itself (`nextServerOrigin`).
 */
export function rewritesStayInternal(serverOrigin: string | undefined): boolean {
  if (!serverOrigin || !URL.canParse(serverOrigin)) return true;
  return !/^(?:127(?:\.\d{1,3}){3}|\[::1\])$/.test(new URL(serverOrigin).hostname);
}

/**
 * The entity of a public URL as the browser sent it (before the Hive-style rewrites), or null for
 * every other path. Mirrors HIVE_PATH_REWRITES and the route folders: `/@a` and `/@a/<section>` are
 * a profile, `/@a/<permlink>` a post; `/user/…`, `/post/a/p`, `/c/name`, `/t/tag` their folders.
 */
export function routeTargetOf(pathname: string): RouteTarget | null {
  const segments = pathname.split("/").filter(Boolean).map(decodeSegment);
  const [first, second, third] = segments;
  if (first === undefined) return null;
  if (first.startsWith("@") && segments.length <= 2) {
    const name = first.slice(1);
    if (second === undefined) return { kind: "account", name };
    if (PROFILE_SEGMENTS.includes(second)) return { kind: "account", name, section: second };
    return { kind: "post", author: name, permlink: second };
  }
  if (first === "user" && second !== undefined && (segments.length === 2 || (segments.length === 3 && PROFILE_SEGMENTS.includes(third)))) {
    return third === undefined ? { kind: "account", name: second } : { kind: "account", name: second, section: third };
  }
  if (first === "post" && segments.length === 3) return { kind: "post", author: second, permlink: third };
  if (first === "c" && segments.length === 2) return { kind: "community", name: second };
  if (first === "t" && segments.length === 2) return { kind: "topic", tag: second };
  return null;
}

/**
 * What the URL's form alone says, the same way each page decides (so the proxy never contradicts
 * a page):
 * - `pass`: the page answers it without a lookup (a redirect to the lower-case or canonical form,
 *   or a topic, whose page always exists once its form is valid);
 * - `missing`: the form can never name one (the page would call notFound());
 * - `lookup`: only the data can tell.
 */
export type FormVerdict = "pass" | "missing" | "lookup";

export function formVerdict(target: RouteTarget): FormVerdict {
  switch (target.kind) {
    case "account":
      if (target.name !== target.name.toLowerCase()) return "pass";
      return isAccountName(target.name) ? "lookup" : "missing";
    case "post":
      if (target.author !== target.author.toLowerCase()) return "pass";
      return isAccountName(target.author) && isPermlink(target.permlink) ? "lookup" : "missing";
    case "community":
      if (target.name !== target.name.toLowerCase()) return "pass";
      return isCommunityName(target.name) ? "lookup" : "missing";
    case "topic":
      if (communityOf(target.tag.trim().toLowerCase())) return "pass";
      return topicOf(target.tag) ? "pass" : "missing";
  }
}

/** The memo key of a target that needs a lookup. */
export function targetKey(target: RouteTarget): string {
  switch (target.kind) {
    case "post":
      return `post:${target.author}/${target.permlink}`;
    case "account":
      return `account:${target.name}`;
    case "community":
      return `community:${target.name}`;
    case "topic":
      return `topic:${target.tag}`;
  }
}

/**
 * How long a lookup's answer is remembered in the process. "Exists" lasts: an account is never
 * deleted, and a post deleted later still gets its page's own not-found. "Missing" is short, so
 * something published a moment ago is found on the next request (and a 404 is never kept long).
 */
export const EXISTENCE = {
  existsTtlMs: { post: 10 * 60_000, account: 60 * 60_000, community: 10 * 60_000, topic: 0 },
  missingTtlMs: 30_000,
  /** Most targets remembered; the oldest are dropped first. */
  maxEntries: 5_000,
  /**
   * The longest the proxy waits for a lookup before it lets the request through (the page then
   * shows its not-found in the stream, with status 200 and noindex). A lookup that finishes later
   * still fills the memo.
   */
  proxyBudgetMs: 1_500,
  /**
   * Retry-After of the 503 an anonymous page load gets when its target is in neither our mirror nor
   * readable from the Hive API now (its share of the budget spent, or every node failing): crawlers
   * back off from exactly those deep URLs while every other page keeps working.
   */
  unavailableRetryAfterSeconds: 120,
} as const;

export type Existence = "exists" | "missing";

/** A lookup's answer: `unavailable` when no source could answer now (not remembered). */
export type ExistenceLookup = Existence | "unavailable";

/** A small time-bounded memo of lookups, oldest dropped first. Pure (the clock is passed in). */
export interface ExistenceMemo {
  get(key: string, now: number): Existence | undefined;
  set(key: string, kind: MissingKind, value: Existence, now: number): void;
  forget(key: string): void;
}

export interface MemoLimits {
  existsTtlMs: Record<MissingKind, number>;
  missingTtlMs: number;
  maxEntries: number;
}

export function createExistenceMemo(limits: MemoLimits = EXISTENCE): ExistenceMemo {
  const entries = new Map<string, { value: Existence; until: number }>();
  return {
    get(key, now) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.until <= now) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    forget(key) {
      entries.delete(key);
    },
    set(key, kind, value, now) {
      const ttl = value === "exists" ? limits.existsTtlMs[kind] : limits.missingTtlMs;
      entries.delete(key);
      if (ttl <= 0) return;
      entries.set(key, { value, until: now + ttl });
      while (entries.size > limits.maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}

/**
 * Whether a request is a page load whose status matters (a browser or crawler asking for the HTML
 * document), as opposed to a client-side navigation or prefetch (RSC), a Server Action (POST) or
 * an asset. Only those pay for a lookup; the others get the page's in-stream not-found.
 *
 * Next.js strips its RSC headers (`RSC`, `Next-Router-Prefetch`, `_rsc`) before the proxy sees the
 * request, so they cannot tell a navigation from a page load there. Fetch Metadata can: a browser
 * sends `Sec-Fetch-Dest: document` only for a page load (`empty` for the router's fetches). Without
 * it (crawlers, old browsers), the request must ask for HTML.
 */
export function isDocumentRequest(method: string, headers: Headers): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  if (headers.has("rsc") || headers.has("next-router-prefetch") || headers.has("next-action")) return false;
  const dest = headers.get("sec-fetch-dest");
  if (dest) return dest === "document";
  return headers.get("accept")?.includes("text/html") ?? false;
}

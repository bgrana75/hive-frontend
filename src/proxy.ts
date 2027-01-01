import { NextResponse, type NextRequest } from "next/server";

import { env } from "@/config/env";
import { absoluteUrl, LOGIN_REQUIRED_PATHS, routePathOf, routes } from "@/config/routes";
import { nextServerOrigin } from "@/config/server-origin";
import {
  EXISTENCE,
  formVerdict,
  rewritesStayInternal,
  isDocumentRequest,
  MISSING_HEADER,
  MISSING_PATH,
  routeTargetOf,
  type MissingKind,
} from "@/domain/existence/existence";
import { mirrorHolds, targetExists } from "@/domain/existence/existence.data";
import { readsInBrowser, renderModeOf, SHELL_PATHS, type RequesterClass } from "@/domain/existence/render-mode";
import { allowedScriptHashes, pagePolicy, type PagePolicy } from "@/domain/security/content-security-policy";
import { NOINDEX, ROBOTS_HEADER, robotsHeaderOf } from "@/domain/seo/indexing";
import { SESSION_COOKIE } from "@/domain/session/session";
import { crawlerVerifier } from "@/server/crawler-dns";
import { clientIpFrom } from "@/server/request";
import { countPageServed, markRequestAccess } from "@/server/request-access";
import { buildShellScripts } from "@/server/static-shell-scripts";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_HEADER, pathLocale, requestLocaleOf, withoutLocale, type Locale } from "@/i18n/locales";

/**
 * The Next.js request proxy. Three jobs, all before the page's shell starts the response:
 *
 * 1. Optimistic auth redirects (CLAUDE.md §3; Next.js authentication guide, "Optimistic checks
 *    with Proxy"): a page that needs login, opened without a session cookie, goes to the login page
 *    and comes back afterwards. The cookie may be stale, so every page and action still checks the
 *    session itself (`verifySession`, `authorizeAction`).
 * 2. A real 404 status for an unknown post, account, community or topic (src/domain/existence).
 *    With Cache Components the static shell is sent first with status 200, so a page's own
 *    notFound() can no longer change the status (Next.js docs `file-conventions/loading.md`
 *    "Status codes"); this check runs before it. Only page loads (not client navigations or
 *    prefetches) are checked, a lookup is bounded by EXISTENCE.proxyBudgetMs and remembered, and
 *    anything uncertain is let through: the page then shows its not-found in the stream (200, noindex).
 *    An anonymous page load whose target no source can read now gets 503 + Retry-After instead, so
 *    crawlers back off from those deep URLs (docs/HAFSQL_NOTES.md §16 "Hive API nodes").
 *    While BROWSER_CHAIN_READS is on, an anonymous reader's post or snap the mirror does not hold is
 *    not looked up at all: a page load gets the light shell and the reader's browser reads the page
 *    (`browserRead`, docs/HAFSQL_NOTES.md §20); search engines verified by DNS keep the server's path.
 * 3. The reader's language and the route (docs/I18N.md §2). Every page lives under
 *    `src/app/[locale]`; a URL that names no locale is served in the reader's choice (LOCALE_COOKIE,
 *    else Accept-Language, else English), a URL that starts with a locale in that locale. Every page
 *    is rewritten here, in one step, to the route that serves it (`routePathOf`: the locale and the
 *    Hive-style paths), with its query: the same mapping as next.config.ts's rewrites, which only
 *    serve where a proxy rewrite cannot stay internal, because the client router misreads their
 *    query (it would show `/`'s page for `/?sort=following`).
 *
 * Every page it answers also carries the search-indexing header while the switch is off
 * (`SEARCH_INDEXING_ENABLED`, docs/SEO.md); the 404s always do. Every response carries the
 * Content-Security-Policy with a fresh nonce (`pagePolicy`, `CSP_MODE`; docs/SECURITY.md).
 */
let scriptHashes: readonly string[] | null = null;

export async function proxy(request: NextRequest) {
  scriptHashes ??= allowedScriptHashes(buildShellScripts());
  const policy = pagePolicy(env.CSP_MODE, env.NODE_ENV === "development", scriptHashes);
  return withPolicy(await answer(request, policy), policy);
}

async function answer(request: NextRequest, policy: PagePolicy | null): Promise<NextResponse> {
  const { cookies, nextUrl } = request;
  const named = pathLocale(nextUrl.pathname);
  const pathname = withoutLocale(nextUrl.pathname);
  if (LOGIN_REQUIRED_PATHS.includes(pathname) && !hasSession(request)) {
    return NextResponse.redirect(new URL(routes.login(`${nextUrl.pathname}${nextUrl.search}`), request.url));
  }
  const locale = named ?? requestLocaleOf(cookies.get(LOCALE_COOKIE)?.value, request.headers.get("accept-language"));
  const browser = LOGIN_REQUIRED_PATHS.includes(pathname) ? null : await browserRead(request, pathname);
  if (browser === "missing") return notFoundResponse(request, "post", locale, policy);
  if (browser === "shell") return shellResponse(request, pathname, locale, policy);
  if (browser === "server") return withIndexingHeader(routeResponse(request, locale, named, policy));
  const verdict = LOGIN_REQUIRED_PATHS.includes(pathname) ? null : await existenceVerdict(request, pathname);
  if (verdict === "unavailable") return unavailableResponse();
  if (verdict) return notFoundResponse(request, verdict, locale, policy);
  return withIndexingHeader(routeResponse(request, locale, named, policy));
}

/** The response with the page's Content-Security-Policy (docs/SECURITY.md); unchanged when CSP_MODE is off. */
function withPolicy(response: NextResponse, policy: PagePolicy | null): NextResponse {
  if (policy) response.headers.set(policy.header, policy.value);
  return response;
}

/** The response with `X-Robots-Tag: noindex, nofollow` while search indexing is off (docs/SEO.md). */
function withIndexingHeader(response: NextResponse): NextResponse {
  const value = robotsHeaderOf(env.SEARCH_INDEXING_ENABLED);
  if (value) response.headers.set(ROBOTS_HEADER, value);
  return response;
}

/**
 * The request's headers plus the chosen language (for the global not-found page, which has no locale
 * segment) and the page's policy (Next.js takes its nonce from the request's policy header).
 */
function withLocale(request: NextRequest, locale: Locale, policy: PagePolicy | null): Headers {
  const headers = new Headers(request.headers);
  headers.set(LOCALE_HEADER, locale);
  if (policy) headers.set(policy.header, policy.value);
  return headers;
}

/**
 * The page in the reader's language: an internal rewrite to the route that serves it, query kept
 * (`/?sort=new` → `/en?sort=new`, `/@alice` → `/pt-BR/user/alice`). Where a rewrite cannot stay
 * internal, next.config.ts's rewrites serve the page in the language its URL names, else English.
 */
function routeResponse(request: NextRequest, locale: Locale, named: Locale | null, policy: PagePolicy | null) {
  if (!rewritesStayInternal(nextServerOrigin())) return NextResponse.next({ request: { headers: withLocale(request, named ?? DEFAULT_LOCALE, policy) } });
  const target = request.nextUrl.clone();
  target.pathname = routePathOf(request.nextUrl.pathname, locale);
  const headers = withLocale(request, locale, policy);
  return target.pathname === request.nextUrl.pathname ? NextResponse.next({ request: { headers } }) : NextResponse.rewrite(target, { request: { headers } });
}

/**
 * The kind of a page load whose target surely does not exist; `unavailable` for an anonymous page
 * load whose target no source can read now (not in the mirror, HafSQL reserved for signed-in readers,
 * the Hive API refusing or failing); else null (the page renders).
 */
async function existenceVerdict(request: NextRequest, pathname: string): Promise<MissingKind | "unavailable" | null> {
  if (!isDocumentRequest(request.method, request.headers)) return null;
  const target = routeTargetOf(pathname);
  if (!target) return null;
  const verdict = formVerdict(target);
  if (verdict === "missing") return target.kind;
  if (verdict === "pass") return null;
  const answer = await withinBudget(targetExists(target), EXISTENCE.proxyBudgetMs);
  if (answer === "missing") return target.kind;
  return answer === "unavailable" && !hasSession(request) ? "unavailable" : null;
}

/**
 * The reader's browser reads the chain (src/domain/existence/render-mode.ts, docs/HAFSQL_NOTES.md
 * §20). For an anonymous reader of a post or snap our mirror does not hold, or of a profile (its
 * main page or snaps): the request is marked so the server makes no chain read for it, and a page
 * load of a page the mirror does not hold is the shell (`shell`); anything else renders the page,
 * which shows the browser views (`server`). A post the mirror knows was deleted is its 404
 * (`missing`); one it holds is its server page (`server`). No chain lookup in any of these. Null:
 * anything else (signed in, a verified search engine, another page, the switch off), which goes on
 * to the usual checks. A verified search engine is marked for its own Hive API share. Every GET of
 * a post or profile URL is counted once (/api/health `browserReads.pages`).
 */
async function browserRead(request: NextRequest, pathname: string): Promise<"server" | "shell" | "missing" | null> {
  const target = routeTargetOf(pathname);
  const read = request.method === "GET" || request.method === "HEAD";
  const document = isDocumentRequest(request.method, request.headers);
  const requester = await requesterOf(request, document && target !== null && target.kind !== "topic");
  if (requester === "crawler") markRequestAccess({ crawler: true });
  const kind = target?.kind === "post" || target?.kind === "account" ? target.kind : null;
  const count = (how: Parameters<typeof countPageServed>[1]) => {
    if (kind && read) countPageServed(kind, how);
  };
  const facts = { enabled: env.BROWSER_CHAIN_READS, requester, target, read };
  // A URL whose form names no page, or one its page redirects (upper case), is left to the usual checks.
  if (!readsInBrowser(facts) || (target?.kind !== "post" && target?.kind !== "account") || formVerdict(target) !== "lookup") {
    count(requester);
    return null;
  }
  const held = await mirrorHolds(target);
  if (held === "deleted") {
    count(requester);
    return document ? "missing" : null;
  }
  markRequestAccess({ browserReads: true });
  const mode = renderModeOf({ ...facts, document, mirrored: held === "live" });
  count(mode === "shell" ? "shell" : "browser-view");
  return mode;
}

/** Who the request is for: a session cookie, else a search engine verified by DNS (only looked up when `verify`), else anonymous. */
async function requesterOf(request: NextRequest, verify: boolean): Promise<RequesterClass> {
  if (hasSession(request)) return "signed-in";
  if (!verify) return "anonymous";
  const ip = clientIpFrom((name) => request.headers.get(name));
  return (await crawlerVerifier.verify(ip, request.headers.get("user-agent"))) ? "crawler" : "anonymous";
}

/**
 * The light shell for a post, snap or profile the reader's browser reads (status 200): a rewrite to the static
 * shell route, not indexed (its content is not in the HTML), with the page's canonical URL in a Link
 * header. Not stored by shared caches: the same URL is a server page for a signed-in reader or a
 * search engine. It reads no database row and makes no chain read.
 */
function shellResponse(request: NextRequest, pathname: string, locale: Locale, policy: PagePolicy | null) {
  const target = routeTargetOf(pathname);
  const headers = withLocale(request, locale, policy);
  const rewrite = request.nextUrl.clone();
  rewrite.pathname = `/${locale}${target?.kind === "account" ? SHELL_PATHS.account : SHELL_PATHS.post}`;
  rewrite.search = "";
  const response = rewritesStayInternal(nextServerOrigin()) ? NextResponse.rewrite(rewrite, { request: { headers } }) : NextResponse.next({ request: { headers } });
  response.headers.set("Cache-Control", "private, no-cache");
  response.headers.set(ROBOTS_HEADER, NOINDEX);
  const canonical = target?.kind === "account" ? routes.user(target.name) : target?.kind === "post" ? routes.post(target.author, target.permlink) : pathname;
  response.headers.set("Link", `<${absoluteUrl(canonical)}>; rel="canonical"`);
  return response;
}

const hasSession = ({ cookies }: NextRequest) => cookies.has(SESSION_COOKIE.secure) || cookies.has(SESSION_COOKIE.insecure);

/**
 * 503 + Retry-After for that one URL, not indexed, not cached: a page whose main entity cannot be
 * read now would otherwise stream its error state with 200. A signed-in reader gets the page.
 */
function unavailableResponse() {
  return new NextResponse("Temporarily unavailable, please retry later.\n", {
    status: 503,
    headers: {
      "Retry-After": String(EXISTENCE.unavailableRetryAfterSeconds),
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      [ROBOTS_HEADER]: NOINDEX,
    },
  });
}

/** The lookup's answer, or null once the budget runs out (the lookup still finishes and fills the memo). */
async function withinBudget<T>(lookup: Promise<T>, budgetMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs);
  });
  try {
    return await Promise.race([lookup, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The root not-found page with a 404 status: a rewrite to a path no route takes, with the kind in
 * a request header so the page shows the right notice (`MissingPage`). Never cached: the target
 * may exist a moment later (just published). The target is the request's own URL with another
 * path (`nextUrl.clone()`, as the Next.js docs do), so it keeps the forwarded protocol and host the
 * router compares it with. Where a rewrite cannot stay internal (`rewritesStayInternal`: the server
 * was started on a loopback IP) the request goes on to the page instead, which shows its own
 * not-found (200, noindex) rather than failing.
 */
function notFoundResponse(request: NextRequest, kind: MissingKind, locale: Locale, policy: PagePolicy | null) {
  if (!rewritesStayInternal(nextServerOrigin())) return withIndexingHeader(NextResponse.next({ request: { headers: withLocale(request, locale, policy) } }));
  const headers = withLocale(request, locale, policy);
  headers.set(MISSING_HEADER, kind);
  const target = request.nextUrl.clone();
  target.pathname = `/${locale}${MISSING_PATH}`;
  target.search = "";
  const response = NextResponse.rewrite(target, { request: { headers } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set(ROBOTS_HEADER, NOINDEX);
  return response;
}

/**
 * Where the proxy runs: every page (each needs its language), as the browser names it (before the
 * rewrites in next.config.ts); never API routes, Next.js assets, the app's metadata files and icons,
 * the service worker (docs/PWA.md: a language rewrite would send `/sw.js` to a page that does not exist),
 * robots.txt or the sitemaps (docs/SEO.md). The
 * matcher must be literal for Next.js; a test checks it covers LOGIN_REQUIRED_PATHS and entity pages.
 */
export const config = {
  matcher: ["/((?!api(?:/|$)|_next/|app-icon/|icon$|apple-icon$|sw\\.js$|favicon\\.ico$|robots\\.txt$|sitemap\\.xml$|sitemaps/).*)"],
};

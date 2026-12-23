import { NextResponse, type NextRequest } from "next/server";

import { LOGIN_REQUIRED_PATHS, routes } from "@/config/routes";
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
import { targetExists } from "@/domain/existence/existence.data";
import { SESSION_COOKIE } from "@/domain/session/session";

/**
 * The Next.js request proxy. Two jobs, both before the page's shell starts the response:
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
 */
export async function proxy(request: NextRequest) {
  const { cookies, nextUrl } = request;
  if (LOGIN_REQUIRED_PATHS.includes(nextUrl.pathname)) {
    if (cookies.has(SESSION_COOKIE.secure) || cookies.has(SESSION_COOKIE.insecure)) return NextResponse.next();
    return NextResponse.redirect(new URL(routes.login(`${nextUrl.pathname}${nextUrl.search}`), request.url));
  }
  const missing = await missingKind(request);
  return missing ? notFoundResponse(request, missing) : NextResponse.next();
}

/** The kind of a page load whose target surely does not exist, else null. */
async function missingKind(request: NextRequest): Promise<MissingKind | null> {
  if (!isDocumentRequest(request.method, request.headers)) return null;
  const target = routeTargetOf(request.nextUrl.pathname);
  if (!target) return null;
  const verdict = formVerdict(target);
  if (verdict === "missing") return target.kind;
  if (verdict === "pass") return null;
  const answer = await withinBudget(targetExists(target), EXISTENCE.proxyBudgetMs);
  return answer === "missing" ? target.kind : null;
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
function notFoundResponse(request: NextRequest, kind: MissingKind) {
  if (!rewritesStayInternal(nextServerOrigin())) return NextResponse.next();
  const headers = new Headers(request.headers);
  headers.set(MISSING_HEADER, kind);
  const target = request.nextUrl.clone();
  target.pathname = MISSING_PATH;
  target.search = "";
  const response = NextResponse.rewrite(target, { request: { headers } });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/**
 * Where the proxy runs: the pages that need login (LOGIN_REQUIRED_PATHS; a test keeps them equal)
 * and the entity pages whose target may not exist, as the browser names them (before the Hive-style
 * rewrites). The matcher must be literal for Next.js.
 */
export const config = {
  matcher: [
    "/submit",
    "/notifications",
    "/settings",
    "/settings/profile",
    "/saved",
    "/wallet",
    "/(@[^/]+)",
    "/(@[^/]+)/:segment",
    "/user/:account/:section?",
    "/post/:author/:permlink",
    "/c/:name",
    "/t/:tag",
  ],
};

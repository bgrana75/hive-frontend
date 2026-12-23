import { NextResponse, type NextRequest } from "next/server";

import { routes } from "@/config/routes";
import { SESSION_COOKIE } from "@/domain/session/session";

/**
 * Optimistic auth redirects only (CLAUDE.md §3; Next.js authentication guide, "Optimistic checks
 * with Proxy"): a page that needs login, opened without a session cookie, goes to the login page
 * and comes back afterwards. No database here: the cookie may be stale, so every page and action
 * still checks the session itself (`verifySession`, `authorizeAction`).
 */
export function proxy(request: NextRequest) {
  const { cookies, nextUrl } = request;
  if (cookies.has(SESSION_COOKIE.secure) || cookies.has(SESSION_COOKIE.insecure)) return NextResponse.next();
  return NextResponse.redirect(new URL(routes.login(`${nextUrl.pathname}${nextUrl.search}`), request.url));
}

/** Runs only on the pages that need login: LOGIN_REQUIRED_PATHS in src/config/routes.ts (a test keeps them equal). */
export const config = {
  matcher: ["/submit", "/notifications", "/settings", "/settings/profile", "/saved", "/wallet"],
};

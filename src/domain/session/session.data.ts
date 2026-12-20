import "server-only";

import { randomBytes } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import { routes } from "@/config/routes";
import { getDb, isDbConfigured } from "@/server/db";
import { isSameOrigin, SECURE_COOKIES } from "@/server/request";

import { hashToken } from "./challenge.data";
import {
  isRotationDue,
  SESSION_COOKIE,
  SESSION_ROTATION_GRACE_MS,
  sessionExpiry,
  toSession,
  type Session,
  type WalletProvider,
} from "./session";

/**
 * The sessions DAL (docs/AUTH.md; Next.js authentication guide, "Database Sessions"). The cookie
 * holds a random 256-bit token; the `session` table holds its SHA-256 and what the session may do.
 * A session is revocable at once (delete the row), rotates its token after a day of use, expires
 * 30 days after its last rotation and at most 90 days after login.
 *
 * Authorisation lives here and in every Server Action (`authorizeAction`); proxy.ts only redirects
 * optimistically on the cookie's presence.
 */

const COOKIE_NAME = SECURE_COOKIES ? SESSION_COOKIE.secure : SESSION_COOKIE.insecure;

const newToken = () => randomBytes(32).toString("base64url");

async function setSessionCookie(token: string, expires: Date) {
  (await cookies()).set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: SECURE_COOKIES,
    // Lax: following a link to us from another site still shows the user logged in; cross-site
    // POSTs (Server Actions) do not carry it, and actions check the origin as well.
    sameSite: "lax",
    path: "/",
    expires,
  });
}

/** The stored session for this request's cookie (current token, or the previous one within the grace). */
const findSessionRow = cache(async () => {
  if (!isDbConfigured()) return null;
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  // Request time from here on (the clock), never prerendered: Next.js may validate a prerender
  // with sample cookies.
  await connection();
  const hash = hashToken(token);
  const now = new Date();
  return getDb().session.findFirst({
    where: {
      OR: [{ id: hash }, { previousId: hash, rotatedAt: { gt: new Date(now.getTime() - SESSION_ROTATION_GRACE_MS) } }],
      expiresAt: { gt: now },
    },
  });
});

/**
 * The logged-in user for this request, or null. De-duplicated per request with React `cache()`.
 * Reads the cookie, so the component that awaits it is request-time: keep it behind <Suspense>.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const row = await findSessionRow();
  return row ? toSession(row) : null;
});

/** For pages that need login: the session, or a redirect to the login page (then back to `next`). */
export async function verifySession(next?: string): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(routes.login(next));
  return session;
}

export type AuthorizeResult = { ok: true; session: Session } | { ok: false; error: "forbidden-origin" | "not-logged-in" };

/**
 * The guard every state-changing Server Action calls first: same origin, a valid session, and the
 * session's token rotated when due (actions may set cookies; renders may not). The account an action
 * acts for is ALWAYS `session.account`, never a value from the client.
 */
export async function authorizeAction(): Promise<AuthorizeResult> {
  if (!(await isSameOrigin())) return { ok: false, error: "forbidden-origin" };
  const row = await findSessionRow();
  if (!row) return { ok: false, error: "not-logged-in" };
  await rotateIfDue(row);
  return { ok: true, session: toSession(row) };
}

/** Replaces the token of a session last rotated over a day ago, keeping the old one for the grace period. */
async function rotateIfDue(row: { id: string; createdAt: Date; rotatedAt: Date }) {
  const now = new Date();
  if (!isRotationDue(row.rotatedAt, now)) return;
  const token = newToken();
  const expiresAt = sessionExpiry(row.createdAt, now);
  // Only the request that still sees the current id rotates; a concurrent one finds nothing to update.
  const { count } = await getDb().session.updateMany({
    where: { id: row.id, rotatedAt: row.rotatedAt },
    data: { id: hashToken(token), previousId: row.id, rotatedAt: now, expiresAt },
  });
  if (count === 1) await setSessionCookie(token, expiresAt);
}

/**
 * Starts a session for `account` after a verified wallet login, replacing any session this browser
 * had (a fresh token on every login: no session fixation). Call from a Server Action.
 */
export async function createWalletSession(account: string, provider: WalletProvider): Promise<Session> {
  const db = getDb();
  const previous = await findSessionRow();
  if (previous) await db.session.deleteMany({ where: { id: previous.id } });

  const token = newToken();
  const now = new Date();
  const expiresAt = sessionExpiry(now, now);
  const row = await db.session.create({
    data: { id: hashToken(token), account, method: "wallet", signing: "wallet", provider, createdAt: now, rotatedAt: now, expiresAt },
  });
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await setSessionCookie(token, expiresAt);
  return toSession(row);
}

/** Logs this browser out: deletes its session and the cookie. */
export async function endSession(): Promise<void> {
  const row = await findSessionRow();
  if (row) await getDb().session.deleteMany({ where: { id: row.id } });
  (await cookies()).delete(COOKIE_NAME);
}

/** Logs the account out on every device. Returns how many sessions ended. */
export async function endAllSessions(account: string): Promise<number> {
  const { count } = await getDb().session.deleteMany({ where: { account } });
  (await cookies()).delete(COOKIE_NAME);
  return count;
}

/**
 * The session for the browser's SessionProvider: never rejects (a database outage shows the user
 * logged out rather than breaking the page). The root layout passes it on without awaiting it.
 */
export function getSessionForClient(): Promise<Session | null> {
  return getSession().catch(() => null);
}

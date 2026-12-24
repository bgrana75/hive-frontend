import "server-only";

import { randomBytes } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import { isGoogleConfigured } from "@/config/env";
import { routes } from "@/config/routes";
import type { LinkSettings } from "@/domain/account-link/account-link";
import { isCreationOffered, isCustodialAccount } from "@/domain/account-creation/account-creation.data";
import { authorityForSettings } from "@/domain/account-link/account-link.data";
import { getAppAuthorityStatus } from "@/domain/app-authority/app-authority.data";
import { isVideoUploadOffered } from "@/domain/media/video-upload.data";
import { isServerSigningReady } from "@/domain/signing/signing.data";
import { getDb, isDbConfigured } from "@/server/db";
import { isSameOrigin, SECURE_COOKIES } from "@/server/request";

import { hashToken } from "./challenge.data";
import {
  decideSigning,
  isRecentSignIn,
  isRotationDue,
  NO_VIEWER,
  SESSION_COOKIE,
  SESSION_ROTATION_GRACE_MS,
  sessionExpiry,
  toSession,
  type Session,
  type SigningFacts,
  type Viewer,
  type WalletProvider,
} from "./session";

/**
 * The sessions DAL (docs/AUTH.md; Next.js authentication guide, "Database Sessions"). The cookie
 * holds a random 256-bit token; the `session` table holds its SHA-256 and how the user signed in.
 * A session is revocable at once (delete the row), rotates its token after a day of use and on
 * every privilege change (linking, unlinking), expires 30 days after its last rotation and at most
 * 90 days after login.
 *
 * Two ways in, one session system:
 * - wallet sessions store the Hive account they proved;
 * - Google sessions store the Google account (`sub`); their Hive account is the CURRENT link,
 *   read on every request, so unlinking ends the pairing on every device at once.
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
    // Lax: following a link to us from another site still shows the user logged in (and the
    // redirect back from Google carries it); cross-site POSTs (Server Actions) do not carry it, and
    // actions check the origin as well.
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

type SessionRow = NonNullable<Awaited<ReturnType<typeof findSessionRow>>>;

/** What a stored session stands for this request: its Hive account (if any) and its Google sign-in. */
interface ResolvedSession {
  row: SessionRow;
  account: string | null;
  google: { sub: string; email: string } | null;
}

async function resolveRow(row: SessionRow): Promise<ResolvedSession> {
  if (row.method !== "google") return { row, account: row.account, google: null };
  if (!row.googleSub) return { row, account: null, google: null };
  const db = getDb();
  const [identity, link] = await Promise.all([
    db.googleIdentity.findUnique({ where: { sub: row.googleSub } }),
    db.accountLink.findUnique({ where: { googleSub: row.googleSub } }),
  ]);
  return { row, account: link?.account ?? null, google: identity ? { sub: identity.sub, email: identity.email } : null };
}

const resolveSession = cache(async (): Promise<ResolvedSession | null> => {
  const row = await findSessionRow();
  return row ? resolveRow(row) : null;
});

/**
 * How a resolved session signs this request (`decideSigning`). Only Google-linked sessions ask the
 * chain (briefly cached); a node outage falls back to wallet signing, never to an error.
 */
async function signingFor({ row, account }: ResolvedSession & { account: string }) {
  const facts: SigningFacts = { method: row.method === "google" ? "google" : "wallet", linked: true, authority: "unknown", signerReady: false };
  if (facts.method === "google") {
    facts.signerReady = isServerSigningReady();
    if (facts.signerReady) facts.authority = await getAppAuthorityStatus(account).catch(() => "unknown" as const);
  }
  return decideSigning(facts);
}

async function toSessionDto(resolved: ResolvedSession): Promise<Session | null> {
  const { row, account } = resolved;
  if (!account) return null;
  const [signing, custodial] = await Promise.all([
    signingFor({ ...resolved, account }),
    row.method === "google" ? isCustodialAccount(account) : false,
  ]);
  return toSession({ account, method: row.method, provider: row.provider, custodial }, signing);
}

/**
 * The logged-in user (a Hive account) for this request, or null. A Google sign-in without a linked
 * account is null here (see `getViewer`). De-duplicated per request with React `cache()`. Reads the
 * cookie, so the component that awaits it is request-time: keep it behind <Suspense>.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const resolved = await resolveSession();
  return resolved ? toSessionDto(resolved) : null;
});

/** Who uses this browser: the Hive session and the Google sign-in (email for its owner only). */
export const getViewer = cache(async (): Promise<Viewer> => {
  const resolved = await resolveSession();
  const googleOffered = isGoogleConfigured();
  const creationOffered = isCreationOffered();
  const videoUploadOffered = isVideoUploadOffered();
  if (!resolved) return { ...NO_VIEWER, googleOffered, creationOffered, videoUploadOffered };
  const { google, account } = resolved;
  const [session, authority] = await Promise.all([
    toSessionDto(resolved),
    google && account ? authorityForSettings(account) : null,
  ]);
  return { session, google: google ? { email: google.email, account, authority } : null, googleOffered, creationOffered, videoUploadOffered };
});

/**
 * The settings page's facts for this browser's user (their own email included), or a redirect to
 * the login page when nobody is signed in. Request-time: keep it behind <Suspense>.
 */
export async function verifyLinkSettings(next: string): Promise<LinkSettings> {
  const resolved = await resolveSession();
  if (!resolved) redirect(routes.login(next));
  const { row, account, google } = resolved;
  // Asked for every session with an account (wallet ones too): Remove is offered whenever granted.
  const authority = account ? await authorityForSettings(account) : null;
  return {
    email: google?.email ?? null,
    account,
    recentSignIn: Boolean(google) && isRecentSignIn(row.createdAt, new Date()),
    authority,
  };
}

/**
 * For pages about this browser's Google sign-in (the new account page): its Google identity, or
 * null for a wallet session; a redirect to the login page when nobody is signed in. Request-time.
 */
export async function verifyGoogleSignIn(next: string): Promise<GoogleActionContext | null> {
  const resolved = await resolveSession();
  if (!resolved) redirect(routes.login(next));
  if (!resolved.google) return null;
  return { ...resolved.google, account: resolved.account, recentSignIn: isRecentSignIn(resolved.row.createdAt, new Date()) };
}

/** For pages that need login: the session, or a redirect to the login page (then back to `next`). */
export async function verifySession(next?: string): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(routes.login(next));
  return session;
}

export type AuthorizeResult = { ok: true; session: Session } | { ok: false; error: "forbidden-origin" | "not-logged-in" };

/**
 * The guard every state-changing Server Action calls first: same origin, a valid session with a
 * Hive account, and the session's token rotated when due (actions may set cookies; renders may
 * not). The account an action acts for is ALWAYS `session.account`, never a value from the client.
 */
export async function authorizeAction(): Promise<AuthorizeResult> {
  if (!(await isSameOrigin())) return { ok: false, error: "forbidden-origin" };
  const resolved = await resolveSession();
  const session = resolved ? await toSessionDto(resolved) : null;
  if (!resolved || !session) return { ok: false, error: "not-logged-in" };
  await rotate(resolved.row);
  return { ok: true, session };
}

/** A Google session as Server Actions about linking see it. Server-only: never sent to the browser. */
export interface GoogleActionContext {
  sub: string;
  email: string;
  /** The currently linked Hive account, or null. */
  account: string | null;
  /** Whether the user signed in with Google recently enough for linking, unlinking and granting. */
  recentSignIn: boolean;
}

export type AuthorizeGoogleResult =
  | { ok: true; google: GoogleActionContext }
  | { ok: false; error: "forbidden-origin" | "not-logged-in" | "not-google" };

/** The guard of the Google-only actions (link, unlink, grant): same origin and a Google session. */
export async function authorizeGoogleAction(): Promise<AuthorizeGoogleResult> {
  if (!(await isSameOrigin())) return { ok: false, error: "forbidden-origin" };
  const resolved = await resolveSession();
  if (!resolved) return { ok: false, error: "not-logged-in" };
  if (!resolved.google) return { ok: false, error: "not-google" };
  await rotate(resolved.row);
  return {
    ok: true,
    google: {
      ...resolved.google,
      account: resolved.account,
      // A Google session is created by a Google sign-in, so its creation time is the sign-in time.
      recentSignIn: isRecentSignIn(resolved.row.createdAt, new Date()),
    },
  };
}

/**
 * Replaces the session's token: when a day old (`force` false), or at once on a privilege change
 * (`force` true; the previous token still works for the grace period, for requests in flight).
 */
async function rotate(row: { id: string; createdAt: Date; rotatedAt: Date }, force = false) {
  const now = new Date();
  if (!force && !isRotationDue(row.rotatedAt, now)) return;
  const token = newToken();
  const expiresAt = sessionExpiry(row.createdAt, now);
  // Only the request that still sees the current id rotates; a concurrent one finds nothing to update.
  const { count } = await getDb().session.updateMany({
    where: { id: row.id, rotatedAt: row.rotatedAt },
    data: { id: hashToken(token), previousId: row.id, rotatedAt: now, expiresAt },
  });
  if (count === 1) await setSessionCookie(token, expiresAt);
}

/** Rotates this browser's session token now (after linking or unlinking: a privilege change). */
export async function rotateSessionNow(): Promise<void> {
  const row = await findSessionRow();
  if (row) await rotate(row, true);
}

/** Replaces this browser's session (if any) with a new one: a fresh token on every login, no fixation. */
async function startSession(data: { account: string | null; method: "wallet" | "google"; provider: WalletProvider | null; googleSub: string | null }) {
  const db = getDb();
  const previous = await findSessionRow();
  if (previous) await db.session.deleteMany({ where: { id: previous.id } });

  const token = newToken();
  const now = new Date();
  const expiresAt = sessionExpiry(now, now);
  const row = await db.session.create({
    data: { id: hashToken(token), ...data, signing: "wallet", createdAt: now, rotatedAt: now, expiresAt },
  });
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await setSessionCookie(token, expiresAt);
  return row;
}

/**
 * Starts a session for `account` after a verified wallet login, replacing any session this browser
 * had. Call from a Server Action.
 */
export async function createWalletSession(account: string, provider: WalletProvider): Promise<Session> {
  const row = await startSession({ account, method: "wallet", provider, googleSub: null });
  return toSession({ account, method: row.method, provider: row.provider }, decideSigning({ method: "wallet", linked: false, authority: "unknown", signerReady: false }));
}

/**
 * Starts a session for a verified Google sign-in (`sub`), replacing any session this browser had.
 * Its Hive account is whatever the Google account is linked to, now and on every later request.
 * Call from the OAuth callback (a Route Handler).
 */
export async function createGoogleSession(sub: string): Promise<void> {
  await startSession({ account: null, method: "google", provider: null, googleSub: sub });
}

/** Logs this browser out: deletes its session and the cookie. */
export async function endSession(): Promise<void> {
  const row = await findSessionRow();
  if (row) await getDb().session.deleteMany({ where: { id: row.id } });
  (await cookies()).delete(COOKIE_NAME);
}

/**
 * Logs the person out on every device: every wallet session of the Hive account and every session
 * of the Google account linked to it (they are the same person), or, for a Google sign-in without
 * a link, every session of that Google account. Returns how many sessions ended.
 */
export async function endAllSessions({ account, googleSub }: { account: string | null; googleSub?: string | null }): Promise<number> {
  const db = getDb();
  const linkedSub = account ? (await db.accountLink.findUnique({ where: { account } }))?.googleSub : null;
  const subs = [...new Set([googleSub, linkedSub].filter((sub): sub is string => Boolean(sub)))];
  const where = [...(account ? [{ account }] : []), ...subs.map((sub) => ({ googleSub: sub }))];
  const { count } = where.length > 0 ? await db.session.deleteMany({ where: { OR: where } }) : { count: 0 };
  (await cookies()).delete(COOKIE_NAME);
  return count;
}

/** For "log out on all devices": who this browser is, as `endAllSessions` takes it. */
export async function currentSessionOwner(): Promise<{ account: string | null; googleSub: string | null } | null> {
  const resolved = await resolveSession();
  return resolved ? { account: resolved.account, googleSub: resolved.google?.sub ?? null } : null;
}

/**
 * The viewer for the browser's SessionProvider: never rejects (a database outage shows the user
 * logged out rather than breaking the page). The root layout passes it on without awaiting it.
 */
export async function getViewerForClient(): Promise<Viewer> {
  // Always request-time: whether Google is offered is the running server's config, not the build's.
  await connection();
  return getViewer().catch(() => ({ ...NO_VIEWER, googleOffered: isGoogleConfigured() }));
}

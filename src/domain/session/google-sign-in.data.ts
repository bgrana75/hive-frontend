import "server-only";

import { cookies } from "next/headers";
import { z } from "zod";

import { routes, safeNextPath } from "@/config/routes";
import { hasQueuedRequest } from "@/domain/account-creation/account-creation.data";
import { recordGoogleSignIn } from "@/domain/account-link/account-link.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getDb } from "@/server/db";
import { authorizationUrl, exchangeCode, googleProvider, newSignInSecrets, sameSecret, verifyIdToken } from "@/server/google";
import { createLogger } from "@/server/logger";
import { clientIp, isNotCrossSite, SECURE_COOKIES, siteOrigin } from "@/server/request";

import { createGoogleSession } from "./session.data";

/**
 * Google sign-in (docs/AUTH.md §9), the two halves the Route Handlers in /api/auth/google call:
 *
 * 1. `startGoogleSignIn`: fresh `state`, `nonce` and PKCE verifier in a 10-minute http-only cookie
 *    (`__Host-` and Secure in production, SameSite=Lax so it comes back with Google's redirect),
 *    then the browser goes to Google.
 * 2. `completeGoogleSignIn`: the cookie is consumed, `state` compared, the code exchanged with the
 *    verifier, the ID token verified (signature, iss, aud, exp, nonce, verified email), the identity
 *    recorded and a Google session started (a new token: no fixation). Google's tokens are dropped.
 */

const log = createLogger("google-sign-in");
const COOKIE_NAME = SECURE_COOKIES ? "__Host-google-oauth" : "google-oauth";
const SIGN_IN_TTL_S = 10 * 60;

const pendingSchema = z.object({ state: z.string(), nonce: z.string(), verifier: z.string(), next: z.string() });

export type GoogleSignInError =
  /** Google sign-in is not configured on this site. */
  | "unavailable"
  /** Started from another site. */
  | "forbidden-origin"
  | "rate-limited"
  /** The user cancelled at Google, or Google reported an error. */
  | "cancelled"
  /** No sign-in in progress in this browser, or its state does not match (expired, replayed, forged). */
  | "state-mismatch"
  /** The code exchange or the ID token failed verification. */
  | "failed"
  /** Google has not verified the account's email, or it is not a usable address. */
  | "email-unverified";

export type StartResult = { ok: true; url: string } | { ok: false; error: GoogleSignInError };

const redirectUri = async () => `${await siteOrigin()}${routes.googleCallback()}`;

export async function startGoogleSignIn(next: string | null): Promise<StartResult> {
  const provider = googleProvider();
  if (!provider) return { ok: false, error: "unavailable" };
  if (!(await isNotCrossSite())) return { ok: false, error: "forbidden-origin" };
  if (!(await hitRateLimit("googleSignInIp", `ip:${await clientIp()}`)).allowed) return { ok: false, error: "rate-limited" };
  const secrets = newSignInSecrets();
  const pending = { ...secrets, next: safeNextPath(next) };
  (await cookies()).set(COOKIE_NAME, Buffer.from(JSON.stringify(pending)).toString("base64url"), {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: SIGN_IN_TTL_S,
  });
  return { ok: true, url: authorizationUrl(provider, { secrets, redirectUri: await redirectUri() }) };
}

async function takePending() {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  store.delete(COOKIE_NAME);
  if (!raw) return null;
  try {
    const parsed = pendingSchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type CompleteResult = { ok: true; next: string } | { ok: false; error: GoogleSignInError };

/** Finishes the sign-in from Google's redirect (`code`, `state`, or `error`). */
export async function completeGoogleSignIn(params: { code: string | null; state: string | null; error: string | null }): Promise<CompleteResult> {
  const provider = googleProvider();
  const pending = await takePending();
  if (!provider) return { ok: false, error: "unavailable" };
  if (params.error) return { ok: false, error: "cancelled" };
  if (!(await hitRateLimit("loginAttemptIp", `ip:${await clientIp()}`)).allowed) return { ok: false, error: "rate-limited" };
  if (!pending || !params.code || !sameSecret(params.state, pending.state)) return { ok: false, error: "state-mismatch" };

  try {
    const exchanged = await exchangeCode(provider, { code: params.code, verifier: pending.verifier, redirectUri: await redirectUri() });
    if (!exchanged.ok) return { ok: false, error: "failed" };
    const verified = await verifyIdToken(provider, exchanged.value, { nonce: pending.nonce });
    if (!verified.ok) {
      log.error(`ID token refused: ${verified.error}`);
      return { ok: false, error: verified.error === "email-unverified" ? "email-unverified" : "failed" };
    }
    if (!(await recordGoogleSignIn(verified.value))) return { ok: false, error: "email-unverified" };
    await createGoogleSession(verified.value.sub);
    const linked = await getDb().accountLink.findUnique({ where: { googleSub: verified.value.sub } });
    if (linked) return { ok: true, next: pending.next };
    // Waiting for an account the app creates: back to its queue page; else the guided steps.
    return { ok: true, next: (await hasQueuedRequest(verified.value.sub, verified.value.email)) ? routes.newAccount() : routes.settings() };
  } catch (error) {
    log.error(`Google sign-in failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, error: "failed" };
  }
}

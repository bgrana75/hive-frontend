import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";

/**
 * Google sign-in, OpenID Connect authorization-code flow with PKCE, `state` and `nonce`, run on the
 * server (Google's "OpenID Connect" guide for web server apps; RFC 7636). The dangerous part, the
 * ID token's signature and claims, is verified with `jose` (panva/jose: MIT, no dependencies,
 * maintained, the JOSE library openid-client is built on) against Google's published keys (JWKS,
 * fetched and cached by jose's remote key set). The protocol steps are three small, fixed requests,
 * so they are written out here rather than pulled in from a framework.
 *
 * Scopes: `openid email` only. Google's tokens are used once, to read the ID token, and never
 * stored; no refresh token is asked for.
 */

export interface OidcProvider {
  /** Accepted `iss` values. Google uses both forms. */
  issuers: readonly string[];
  authorizationEndpoint: string;
  tokenEndpoint: string;
  clientId: string;
  clientSecret: string;
  /** The provider's signing keys (jose: createRemoteJWKSet in production, a local set in tests). */
  keys: JWTVerifyGetKey;
  fetch?: typeof fetch;
}

export const GOOGLE_ENDPOINTS = {
  issuers: ["https://accounts.google.com", "accounts.google.com"],
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
  jwksUri: "https://www.googleapis.com/oauth2/v3/certs",
} as const;

const SCOPE = "openid email";
/** Clock difference tolerated on `exp` / `iat` (seconds). */
const CLOCK_TOLERANCE_S = 60;

const randomValue = () => randomBytes(32).toString("base64url");

/** The one-time values of a sign-in: kept in a short-lived http-only cookie, compared on return. */
export interface SignInSecrets {
  state: string;
  nonce: string;
  /** PKCE code verifier; Google gets only its SHA-256 (code_challenge, S256). */
  verifier: string;
}

export function newSignInSecrets(): SignInSecrets {
  return { state: randomValue(), nonce: randomValue(), verifier: randomValue() };
}

export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** Where to send the browser to sign in with Google. */
export function authorizationUrl(
  provider: Pick<OidcProvider, "authorizationEndpoint" | "clientId">,
  { secrets, redirectUri, loginHint }: { secrets: SignInSecrets; redirectUri: string; loginHint?: string },
): string {
  const url = new URL(provider.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    scope: SCOPE,
    state: secrets.state,
    nonce: secrets.nonce,
    code_challenge: pkceChallenge(secrets.verifier),
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

/** Constant-time comparison of two strings (state, nonce). */
export function sameSecret(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type OidcError =
  /** The token endpoint refused the code (expired, used, wrong verifier or redirect). */
  | "exchange-failed"
  /** The ID token's signature does not verify against the provider's keys, or it is malformed. */
  | "bad-signature"
  | "wrong-issuer"
  | "wrong-audience"
  | "expired"
  | "nonce-mismatch"
  /** The email is missing or Google has not verified it. */
  | "email-unverified"
  /** Required claims missing or malformed. */
  | "invalid-token";

export type OidcResult<T> = { ok: true; value: T } | { ok: false; error: OidcError };

const tokenResponseSchema = z.object({ id_token: z.string().min(1) });

/** Exchanges the authorization code (with the PKCE verifier) for the ID token. Network errors throw. */
export async function exchangeCode(
  provider: OidcProvider,
  { code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string },
): Promise<OidcResult<string>> {
  const response = await (provider.fetch ?? fetch)(provider.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return { ok: false, error: "exchange-failed" };
  const parsed = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? { ok: true, value: parsed.data.id_token } : { ok: false, error: "exchange-failed" };
}

/** What we keep from a verified ID token. */
export interface GoogleIdentityClaims {
  /** Google's stable account id. */
  sub: string;
  /** Verified email address. */
  email: string;
}

const claimsSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().min(3).max(320).optional(),
  email_verified: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
  nonce: z.string().optional(),
  azp: z.string().optional(),
});

/**
 * Verifies an ID token: signature against the provider's keys (RS256 only), `iss`, `aud`, `exp`
 * and `iat` (jose), then `nonce` (equal to the one we sent), `azp` (if present, our client id) and
 * a verified email.
 */
export async function verifyIdToken(
  provider: Pick<OidcProvider, "issuers" | "clientId" | "keys">,
  idToken: string,
  { nonce, now }: { nonce: string; now?: Date },
): Promise<OidcResult<GoogleIdentityClaims>> {
  let payload: unknown;
  try {
    ({ payload } = await jwtVerify(idToken, provider.keys, {
      issuer: [...provider.issuers],
      audience: provider.clientId,
      algorithms: ["RS256"],
      clockTolerance: CLOCK_TOLERANCE_S,
      requiredClaims: ["sub", "exp", "iat"],
      currentDate: now,
    }));
  } catch (error) {
    return { ok: false, error: joseError(error) };
  }
  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) return { ok: false, error: "invalid-token" };
  const { sub, email, email_verified: verified, nonce: tokenNonce, azp } = claims.data;
  if (!sameSecret(tokenNonce, nonce)) return { ok: false, error: "nonce-mismatch" };
  if (azp !== undefined && azp !== provider.clientId) return { ok: false, error: "wrong-audience" };
  if (!email || (verified !== true && verified !== "true")) return { ok: false, error: "email-unverified" };
  return { ok: true, value: { sub, email } };
}

function joseError(error: unknown): OidcError {
  if (error instanceof joseErrors.JWTExpired) return "expired";
  if (error instanceof joseErrors.JWTClaimValidationFailed) {
    if (error.claim === "iss") return "wrong-issuer";
    if (error.claim === "aud") return "wrong-audience";
    return "invalid-token";
  }
  return "bad-signature";
}

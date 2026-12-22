import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  authorizationUrl,
  exchangeCode,
  GOOGLE_ENDPOINTS,
  newSignInSecrets,
  pkceChallenge,
  sameSecret,
  verifyIdToken,
  type OidcProvider,
} from "./oidc";

/**
 * The OIDC flow against a fake issuer: an RSA key pair made per run, its public half as the JWKS,
 * and a fake token endpoint. Nothing talks to Google.
 */

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const ISSUER = "https://accounts.google.com";
const NOW = new Date("2026-12-22T10:00:00Z");
const NONCE = "the-nonce-we-sent";

type Key = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let issuerKey: Key;
let strangerKey: Key;
let provider: OidcProvider;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  issuerKey = pair.privateKey;
  strangerKey = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  provider = {
    issuers: GOOGLE_ENDPOINTS.issuers,
    authorizationEndpoint: GOOGLE_ENDPOINTS.authorizationEndpoint,
    tokenEndpoint: "https://issuer.test/token",
    clientId: CLIENT_ID,
    clientSecret: "test-secret",
    keys: createLocalJWKSet({ keys: [jwk] }),
  };
});

const claims = (overrides: JWTPayload = {}): JWTPayload => ({
  iss: ISSUER,
  aud: CLIENT_ID,
  sub: "110169484474386276334",
  email: "Alice.Smith@gmail.com",
  email_verified: true,
  nonce: NONCE,
  iat: Math.floor(NOW.getTime() / 1000) - 10,
  exp: Math.floor(NOW.getTime() / 1000) + 3600,
  ...overrides,
});

async function token(payload: JWTPayload, key: Key = issuerKey, kid = "k1") {
  return new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid }).sign(key);
}

const verify = async (idToken: string, nonce = NONCE) => verifyIdToken(provider, idToken, { nonce, now: NOW });

describe("verifyIdToken", () => {
  it("accepts a valid token and returns the stable id and the email", async () => {
    expect(await verify(await token(claims()))).toEqual({ ok: true, value: { sub: "110169484474386276334", email: "Alice.Smith@gmail.com" } });
  });

  it("accepts both of Google's issuer spellings and email_verified as a string", async () => {
    expect((await verify(await token(claims({ iss: "accounts.google.com", email_verified: "true" })))).ok).toBe(true);
  });

  it("refuses a token signed by another key, or tampered with", async () => {
    expect(await verify(await token(claims(), strangerKey))).toEqual({ ok: false, error: "bad-signature" });
    const valid = await token(claims());
    const [header, , signature] = valid.split(".");
    const forged = Buffer.from(JSON.stringify(claims({ sub: "someone-else" }))).toString("base64url");
    expect(await verify(`${header}.${forged}.${signature}`)).toEqual({ ok: false, error: "bad-signature" });
    expect(await verify("not.a.jwt")).toEqual({ ok: false, error: "bad-signature" });
  });

  it("refuses an unsigned token (alg none) and other algorithms", async () => {
    const none = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(JSON.stringify(claims())).toString("base64url")}.`;
    expect((await verify(none)).ok).toBe(false);
    const hs = await new SignJWT(claims()).setProtectedHeader({ alg: "HS256", kid: "k1" }).sign(new TextEncoder().encode("x".repeat(32)));
    expect((await verify(hs)).ok).toBe(false);
  });

  it("refuses the wrong issuer or audience", async () => {
    expect(await verify(await token(claims({ iss: "https://evil.example" })))).toEqual({ ok: false, error: "wrong-issuer" });
    expect(await verify(await token(claims({ aud: "another-client" })))).toEqual({ ok: false, error: "wrong-audience" });
    expect(await verify(await token(claims({ azp: "another-client" })))).toEqual({ ok: false, error: "wrong-audience" });
  });

  it("refuses an expired token", async () => {
    const past = Math.floor(NOW.getTime() / 1000) - 3600;
    expect(await verify(await token(claims({ iat: past - 3600, exp: past })))).toEqual({ ok: false, error: "expired" });
  });

  it("refuses a nonce that is not the one we sent, or none", async () => {
    expect(await verify(await token(claims()), "another-nonce")).toEqual({ ok: false, error: "nonce-mismatch" });
    expect(await verify(await token(claims({ nonce: undefined })))).toEqual({ ok: false, error: "nonce-mismatch" });
  });

  it("refuses an unverified or missing email", async () => {
    expect(await verify(await token(claims({ email_verified: false })))).toEqual({ ok: false, error: "email-unverified" });
    expect(await verify(await token(claims({ email_verified: "false" })))).toEqual({ ok: false, error: "email-unverified" });
    expect(await verify(await token(claims({ email_verified: undefined })))).toEqual({ ok: false, error: "email-unverified" });
    expect(await verify(await token(claims({ email: undefined })))).toEqual({ ok: false, error: "email-unverified" });
  });

  it("refuses a token without a subject", async () => {
    expect((await verify(await token(claims({ sub: undefined })))).ok).toBe(false);
  });
});

describe("authorizationUrl", () => {
  it("asks for the code flow with PKCE (S256), state, nonce and only openid email", () => {
    const secrets = newSignInSecrets();
    const url = new URL(authorizationUrl(provider, { secrets, redirectUri: "https://hivebr.app/api/auth/google/callback" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: "https://hivebr.app/api/auth/google/callback",
      scope: "openid email",
      state: secrets.state,
      nonce: secrets.nonce,
      code_challenge: pkceChallenge(secrets.verifier),
      code_challenge_method: "S256",
      access_type: "online",
      prompt: "select_account",
    });
    expect(url.searchParams.get("code_challenge")).not.toBe(secrets.verifier);
  });

  it("makes fresh, unguessable secrets each time", () => {
    const a = newSignInSecrets();
    const b = newSignInSecrets();
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(a.state);
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("computes the RFC 7636 S256 challenge", () => {
    // RFC 7636 appendix B.
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("sameSecret", () => {
  it("compares state values exactly", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abd")).toBe(false);
    expect(sameSecret("abc", "abcd")).toBe(false);
    expect(sameSecret("", "")).toBe(false);
    expect(sameSecret(null, "abc")).toBe(false);
  });
});

describe("exchangeCode", () => {
  it("posts the code, verifier and client credentials, and returns the ID token", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ id_token: "jwt", access_token: "ignored" }), { status: 200 }));
    const result = await exchangeCode({ ...provider, fetch: fetchFn as unknown as typeof fetch }, { code: "c", verifier: "v", redirectUri: "https://r" });
    expect(result).toEqual({ ok: true, value: "jwt" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://issuer.test/token");
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: "authorization_code",
      code: "c",
      code_verifier: "v",
      redirect_uri: "https://r",
      client_id: CLIENT_ID,
      client_secret: "test-secret",
    });
  });

  it("reports a refused code", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    expect(await exchangeCode({ ...provider, fetch: fetchFn as unknown as typeof fetch }, { code: "c", verifier: "v", redirectUri: "r" })).toEqual({
      ok: false,
      error: "exchange-failed",
    });
  });
});

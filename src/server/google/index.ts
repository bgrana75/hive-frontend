import "server-only";

import { createRemoteJWKSet } from "jose";

import { env, isGoogleConfigured } from "@/config/env";
import { singleton } from "@/server/singleton";

import { GOOGLE_ENDPOINTS, type OidcProvider } from "./oidc";

export type { GoogleIdentityClaims, OidcError, OidcResult, SignInSecrets } from "./oidc";
export { authorizationUrl, exchangeCode, newSignInSecrets, sameSecret, verifyIdToken } from "./oidc";

/**
 * The Google gateway (docs/AUTH.md §9): Google as an OpenID Connect provider, configured from
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET. Null when they are not set: then Google sign-in is not
 * offered. Only `*.data.ts` files call it.
 */
export function googleProvider(): OidcProvider | null {
  if (!isGoogleConfigured() || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
  return {
    issuers: GOOGLE_ENDPOINTS.issuers,
    authorizationEndpoint: GOOGLE_ENDPOINTS.authorizationEndpoint,
    tokenEndpoint: GOOGLE_ENDPOINTS.tokenEndpoint,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    // jose fetches Google's keys on first use, caches them and refetches on an unknown key id.
    keys: singleton("google-jwks", () => createRemoteJWKSet(new URL(GOOGLE_ENDPOINTS.jwksUri))),
  };
}

export { isGoogleConfigured };

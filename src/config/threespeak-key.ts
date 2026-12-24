import "server-only";

/**
 * The 3Speak embed API key (`THREESPEAK_API_KEY`, `sk_…`), read from the server environment. It
 * authenticates our app to 3Speak, which then trusts the `owner` we name in each upload token, so it
 * is kept out of the general `env` object: a lint boundary (`boundaries/threespeak-key`) lets only
 * the 3Speak gateway (src/server/threespeak) import this file. Never log, return or serialise it.
 * Unset or empty means video uploads are not configured.
 */
export function readThreeSpeakApiKey(): string | null {
  const value = process.env.THREESPEAK_API_KEY?.trim();
  return value ? value : null;
}

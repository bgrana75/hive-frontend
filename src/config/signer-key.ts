import "server-only";

/**
 * The app account's posting key (`HIVEBRAPP_POSTING_KEY`, a WIF private key), read from the server
 * environment. Kept out of the general `env` object on purpose: a lint boundary (`boundaries/
 * signer-key` in eslint.config.mjs) lets only the signer gateway (src/server/signer) import this
 * file, so no other code can reach the key. Never log, return or serialise what this returns.
 * Unset or empty means server signing is not configured.
 */
export function readAppPostingKey(): string | null {
  const value = process.env.HIVEBRAPP_POSTING_KEY?.trim();
  return value ? value : null;
}

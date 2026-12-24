import "server-only";

/**
 * The app account's ACTIVE key (`HIVEBRAPP_ACTIVE_KEY`, a WIF private key), used for one thing
 * only: `create_claimed_account` with the app account as creator (docs/AUTH.md §10). Kept out of
 * the general `env` object on purpose: a lint boundary (`boundaries/creator-key` in
 * eslint.config.mjs) lets only the account creator gateway (src/server/account-creator) import
 * this file. Never log, return or serialise what this returns. Unset or empty means account
 * creation is not configured.
 */
export function readAppActiveKey(): string | null {
  const value = process.env.HIVEBRAPP_ACTIVE_KEY?.trim();
  return value ? value : null;
}

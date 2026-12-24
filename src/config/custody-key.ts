import "server-only";

/**
 * The secrets of key custody (docs/AUTH.md §10), outside the database and outside the general
 * `env` object: a lint boundary (`boundaries/custody-key` in eslint.config.mjs) lets only the
 * custody gateway (src/server/custody) import this file. Never log, return or serialise them.
 *
 * - `CUSTODY_ENCRYPTION_KEYS`: the AES-256-GCM keys that seal custodial owner keys, as a comma
 *   separated list of `<version>:<32 bytes in base64>` (e.g. `1:…`). The highest version seals new
 *   records; older versions stay listed until every record sealed with them was re-sealed or
 *   claimed. Unset means account creation cannot run.
 * - `ACCOUNT_CREATION_EMAIL_KEY`: the HMAC-SHA256 key (32 bytes in base64) of the normalised email
 *   fingerprint that stops one mailbox creating two accounts. Never rotated: a new key would let
 *   every earlier mailbox create again.
 */
export function readCustodyKeys(): string | null {
  const value = process.env.CUSTODY_ENCRYPTION_KEYS?.trim();
  return value ? value : null;
}

export function readEmailFingerprintKey(): string | null {
  const value = process.env.ACCOUNT_CREATION_EMAIL_KEY?.trim();
  return value ? value : null;
}

import "server-only";

import { createHash } from "node:crypto";

import { Signature } from "hive-tx";

/**
 * Hive signature crypto for the server: the only place `hive-tx` is used (besides its tests).
 * Pure computation, no I/O. `hive-tx` (MIT, zero runtime dependencies, maintained) bundles the
 * audited `@noble/secp256k1` and `@noble/hashes` and speaks Hive's key format (STM… public keys,
 * 65-byte compact recoverable signatures as 130 hex characters).
 *
 * The later signer gateway (docs/AUTH.md §4) builds and signs transactions with the same library.
 */

/** A 65-byte compact recoverable signature as hex, as Keychain, HiveAuth, Peak Vault and Ledger return. */
const SIGNATURE_HEX = /^[0-9a-f]{130}$/i;

/** SHA-256 of the UTF-8 message: what `requestSignBuffer` (and the other wallets) sign. */
export function messageDigest(message: string): Uint8Array {
  return createHash("sha256").update(message, "utf8").digest();
}

/**
 * The public key (STM…) that produced `signature` over `message`, or null when the signature is
 * malformed or recovers no valid key. The caller decides whether that key may act for an account.
 */
export function recoverSigningKey(message: string, signature: string): string | null {
  const hex = signature.replace(/^0x/, "");
  if (!SIGNATURE_HEX.test(hex)) return null;
  try {
    return Signature.from(hex).getPublicKey(messageDigest(message)).toString();
  } catch {
    return null;
  }
}

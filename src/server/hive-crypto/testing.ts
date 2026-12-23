import { PrivateKey, Signature, utils } from "hive-tx";

/**
 * Throwaway keypairs for tests: generated in memory, never stored, never used on chain.
 * Test-only; nothing in the app imports this file.
 */
export interface TestKey {
  publicKey: string;
  /** The private key as WIF, for tests that hand a key to the signer gateway. */
  wif: string;
  /** Signs the SHA-256 of `message` like Keychain's `requestSignBuffer`: 130 hex characters. */
  sign(message: string): string;
}

export function generateTestKey(): TestKey {
  const key = PrivateKey.randomKey();
  return { publicKey: key.createPublic().toString(), wif: key.toString(), sign: (message) => utils.signMessage(message, key) };
}

/** The public key that made `signature` (130 hex) over the 32-byte `digest`. */
export const recoverFromDigest = (digest: Uint8Array, signature: string): string => Signature.from(signature).getPublicKey(digest).toString();

/** hive-tx's own image signer (the hoster's reference): a second, independent implementation to compare with. */
export const referenceImageSignature = (image: Uint8Array, wif: string): string => utils.signImage(image, PrivateKey.fromString(wif));

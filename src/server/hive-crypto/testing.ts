import { PrivateKey, utils } from "hive-tx";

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

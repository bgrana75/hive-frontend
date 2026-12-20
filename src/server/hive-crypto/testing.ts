import { PrivateKey, utils } from "hive-tx";

/**
 * Throwaway keypairs for tests: generated in memory, never stored, never used on chain.
 * Test-only; nothing in the app imports this file.
 */
export interface TestKey {
  publicKey: string;
  /** Signs the SHA-256 of `message` like Keychain's `requestSignBuffer`: 130 hex characters. */
  sign(message: string): string;
}

export function generateTestKey(): TestKey {
  const key = PrivateKey.randomKey();
  return { publicKey: key.createPublic().toString(), sign: (message) => utils.signMessage(message, key) };
}

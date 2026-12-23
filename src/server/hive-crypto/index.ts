import "server-only";

import { createHash } from "node:crypto";

import { PrivateKey, Signature, Transaction, type TransactionType } from "hive-tx";

/**
 * Hive signature crypto for the server: the only place `hive-tx` is used (besides its tests).
 * Pure computation, no I/O. `hive-tx` (MIT, zero runtime dependencies, maintained) bundles the
 * audited `@noble/secp256k1` and `@noble/hashes` and speaks Hive's key format (STM… public keys,
 * 65-byte compact recoverable signatures as 130 hex characters).
 *
 * Also the transaction signing primitives of the signer gateway (src/server/signer, docs/AUTH.md
 * §4): serialise, digest and sign a transaction with a key the gateway holds.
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

/** The prefix the Hive image hoster puts before the file's bytes before hashing (its upload challenge). */
export const IMAGE_SIGNING_CHALLENGE = "ImageSigningChallenge";

/**
 * The image hoster's upload challenge for `image`: SHA-256 of "ImageSigningChallenge" followed by
 * the file's raw bytes (openhive-network/imagehoster `src/upload.ts`). The only digest
 * `SigningKey.signImageUpload` signs.
 */
export function imageChallengeDigest(image: Uint8Array): Uint8Array {
  return createHash("sha256").update(IMAGE_SIGNING_CHALLENGE, "utf8").update(image).digest();
}

/** A Hive operation as `[name, body]`, as broadcast. */
export type HiveOperation = readonly [name: string, body: Readonly<Record<string, unknown>>];

/** A transaction before signing: reference block, expiry (UTC, no zone, seconds), operations. */
export interface UnsignedTransaction {
  ref_block_num: number;
  ref_block_prefix: number;
  /** "2026-12-22T10:00:00": UTC without a zone, as the chain writes it. */
  expiration: string;
  operations: readonly HiveOperation[];
  extensions: [];
}

export interface SignedTransaction extends UnsignedTransaction {
  signatures: string[];
}

/**
 * A private key held in memory by its one owner (the signer gateway), opaque to everything else:
 * it can sign and say its public key, and it never serialises (no toString, no JSON) to its WIF.
 */
export interface SigningKey {
  readonly publicKey: string;
  /** Signs `transaction` (chain id + serialised bytes, SHA-256). Returns the signed copy and its id. */
  signTransaction(transaction: UnsignedTransaction): { transaction: SignedTransaction; txId: string };
  /**
   * Signs the image hoster's upload challenge for these file bytes (`imageChallengeDigest`), as 130
   * hex characters. It hashes the bytes itself with the challenge prefix, so it cannot be made to
   * sign a transaction digest or any other chosen 32 bytes: the result is only good for uploading
   * exactly this file.
   */
  signImageUpload(image: Uint8Array): string;
}

/** Builds a SigningKey from a WIF private key, or null when the text is not a valid key. */
export function loadSigningKey(wif: string): SigningKey | null {
  let key: PrivateKey;
  try {
    key = PrivateKey.fromString(wif);
  } catch {
    return null;
  }
  const publicKey = key.createPublic().toString();
  const signingKey: SigningKey = {
    publicKey,
    signTransaction(transaction) {
      const tx = new Transaction({ transaction: toTransactionType(transaction) });
      const signed = tx.sign(key);
      return { transaction: { ...transaction, signatures: [...signed.signatures] }, txId: tx.digest().txId };
    },
    signImageUpload(image) {
      return key.sign(imageChallengeDigest(image)).customToString();
    },
  };
  // Nothing about the key may leak through logging or serialisation of this object.
  Object.defineProperty(signingKey, "toJSON", { value: () => ({ publicKey }) });
  return Object.freeze(signingKey);
}

/** The id and the public keys that signed a transaction (each signature recovered over its digest). */
export function transactionSigners(transaction: SignedTransaction): { txId: string; signers: string[] } {
  const tx = new Transaction({ transaction: toTransactionType({ ...transaction }) });
  const { digest, txId } = tx.digest();
  return {
    txId,
    signers: transaction.signatures.map((signature) => Signature.from(signature).getPublicKey(digest).toString()),
  };
}

/** hive-tx's own transaction shape (it serialises the operations itself; no network involved). */
function toTransactionType(transaction: UnsignedTransaction & { signatures?: string[] }): TransactionType {
  return {
    ref_block_num: transaction.ref_block_num,
    ref_block_prefix: transaction.ref_block_prefix,
    expiration: transaction.expiration,
    extensions: [],
    operations: transaction.operations.map(([name, body]) => [name, { ...body }]) as unknown as TransactionType["operations"],
    signatures: [...(transaction.signatures ?? [])],
  };
}

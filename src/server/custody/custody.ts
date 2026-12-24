import "server-only";

import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { publicKeyOfWif } from "@/server/hive-crypto";

/**
 * Key custody (docs/AUTH.md §10 "Custody storage"): the owner private keys of accounts the app
 * created and holds until their users claim them, sealed with AES-256-GCM under a secret that lives
 * only in the server environment (`CUSTODY_ENCRYPTION_KEYS`), never in the database.
 *
 * - One random 96-bit nonce per record (never reused: a fresh `randomBytes(12)` for every seal).
 * - Associated data binds a record to its account and key version, so a ciphertext copied to
 *   another account's row, or relabelled with another version, fails authentication.
 * - The plaintext is the owner key's WIF (its own checksum is a second integrity check).
 *
 * Decryption exists only here (`open`, not exported). In stage 1 it runs only as a self-check:
 * right after sealing (`seal`) and once more from the stored record right before the account is
 * broadcast (`verify`), each comparing the decrypted key's public key with the one that goes on
 * chain, then dropping it. Nothing here logs, and errors never carry a key, a nonce or a ciphertext.
 */

/** What is stored per custodial account (table `custody_key`). */
export interface SealedOwnerKey {
  keyVersion: number;
  /** 12 bytes. */
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  /** 16 bytes. */
  authTag: Uint8Array;
}

export type CustodyStatus = "ready" | "not-configured" | "invalid-key";

export class CustodyError extends Error {
  readonly kind: Exclude<CustodyStatus, "ready"> | "self-check-failed";

  constructor(kind: CustodyError["kind"]) {
    super(`custody: ${kind}`);
    this.name = "CustodyError";
    this.kind = kind;
  }
}

export interface CustodyDeps {
  /** `CUSTODY_ENCRYPTION_KEYS` ("<version>:<base64 32 bytes>,…"), or null. Read once. */
  readKeys: () => string | null;
  /** `ACCOUNT_CREATION_EMAIL_KEY` (base64, 32 bytes), or null. Read once. */
  readEmailKey: () => string | null;
}

export interface Custody {
  status(): CustodyStatus;
  /** Seals `ownerWif` for `account` under the newest key version, then decrypts and compares it with `ownerPublicKey`. Throws CustodyError. */
  seal(account: string, ownerWif: string, ownerPublicKey: string): SealedOwnerKey;
  /** The stage-1 self-check of a stored record: it decrypts for `account` and its key is `ownerPublicKey`. Never throws. */
  verify(account: string, sealed: SealedOwnerKey, ownerPublicKey: string): boolean;
  /** HMAC-SHA256 (hex) of a normalised email: the stored uniqueness guard, never the address itself. Throws CustodyError. */
  emailFingerprint(normalisedEmail: string): string;
  /** Whether the email fingerprint key is configured and valid. */
  emailFingerprintReady(): boolean;
}

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const ALGORITHM = "aes-256-gcm";

/** The associated data of a record: format, account and key version. */
export const associatedData = (account: string, keyVersion: number) => Buffer.from(`hivebr.app/custody/v1\n${account}\n${keyVersion}`, "utf8");

/** Parses "<version>:<base64>,…" into version → 32-byte key; null when any entry is malformed. */
export function parseCustodyKeys(text: string): Map<number, Buffer> | null {
  const keys = new Map<number, Buffer>();
  for (const entry of text.split(",").map((part) => part.trim()).filter(Boolean)) {
    const match = /^(\d{1,6}):([A-Za-z0-9+/]+={0,2})$/.exec(entry);
    if (!match) return null;
    const version = Number(match[1]);
    const key = Buffer.from(match[2], "base64");
    if (version < 1 || key.length !== KEY_BYTES || keys.has(version)) return null;
    keys.set(version, key);
  }
  return keys.size > 0 ? keys : null;
}

const parseEmailKey = (text: string): Buffer | null => {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const key = Buffer.from(text, "base64");
  return key.length === KEY_BYTES ? key : null;
};

/** Decrypts a record; null when it does not authenticate (wrong key, account, version or tampered bytes). */
function open(keys: Map<number, Buffer>, account: string, sealed: SealedOwnerKey): string | null {
  const key = keys.get(sealed.keyVersion);
  if (!key || sealed.nonce.length !== NONCE_BYTES || sealed.authTag.length !== TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, sealed.nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(associatedData(account, sealed.keyVersion));
    decipher.setAuthTag(sealed.authTag);
    return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const sameText = (a: string, b: string) => {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
};

export function createCustody(deps: CustodyDeps): Custody {
  let loaded: { status: CustodyStatus; keys: Map<number, Buffer> | null } | undefined;
  let emailKey: Buffer | null | undefined;

  const load = () => {
    if (loaded === undefined) {
      const text = deps.readKeys();
      const keys = text === null ? null : parseCustodyKeys(text);
      loaded = { status: text === null ? "not-configured" : keys === null ? "invalid-key" : "ready", keys };
    }
    return loaded;
  };
  const status = () => load().status;
  const loadEmailKey = () => {
    if (emailKey === undefined) {
      const text = deps.readEmailKey();
      emailKey = text === null ? null : parseEmailKey(text);
    }
    return emailKey;
  };

  const ready = () => {
    const { status: current, keys } = load();
    if (current !== "ready" || keys === null) throw new CustodyError(current === "ready" ? "not-configured" : current);
    return keys;
  };

  const matches = (all: Map<number, Buffer>, account: string, sealed: SealedOwnerKey, ownerPublicKey: string) => {
    const wif = open(all, account, sealed);
    if (wif === null) return false;
    const derived = publicKeyOfWif(wif);
    return derived !== null && sameText(derived, ownerPublicKey);
  };

  return {
    status,
    seal(account, ownerWif, ownerPublicKey) {
      const all = ready();
      const keyVersion = Math.max(...all.keys());
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, all.get(keyVersion) as Buffer, nonce, { authTagLength: TAG_BYTES });
      cipher.setAAD(associatedData(account, keyVersion));
      const ciphertext = Buffer.concat([cipher.update(ownerWif, "utf8"), cipher.final()]);
      const sealed: SealedOwnerKey = { keyVersion, nonce, ciphertext, authTag: cipher.getAuthTag() };
      // Self-check: what was sealed opens again to the key whose public key goes on chain.
      if (!matches(all, account, sealed, ownerPublicKey)) throw new CustodyError("self-check-failed");
      return sealed;
    },
    verify(account, sealed, ownerPublicKey) {
      const { keys } = load();
      return keys !== null && matches(keys, account, sealed, ownerPublicKey);
    },
    emailFingerprint(normalisedEmail) {
      const key = loadEmailKey();
      if (!key) throw new CustodyError("not-configured");
      return createHmac("sha256", key).update(`hivebr.app/email/v1\n${normalisedEmail}`, "utf8").digest("hex");
    },
    emailFingerprintReady: () => loadEmailKey() !== null,
  };
}

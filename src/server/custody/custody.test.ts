import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { generateAccountKeys } from "@/server/hive-crypto";

import { associatedData, createCustody, CustodyError, parseCustodyKeys, type SealedOwnerKey } from "./custody";

/**
 * Custody with throwaway secrets made here (random bytes, never stored): the AES-256-GCM round trip,
 * tamper detection and the self-checks. No key used here ever exists outside this process.
 */

const secret = () => randomBytes(32).toString("base64");

function setup(keys = `1:${secret()}`, emailKey: string | null = secret()) {
  return createCustody({ readKeys: () => keys, readEmailKey: () => emailKey });
}

const flip = (bytes: Uint8Array, index = 0): Uint8Array => {
  const copy = Uint8Array.from(bytes);
  copy[index] ^= 0x01;
  return copy;
};

describe("seal and verify", () => {
  it("seals an owner key that verifies against its public key, under the newest key version", () => {
    const custody = setup(`1:${secret()},3:${secret()},2:${secret()}`);
    const { ownerWif, publicKeys } = generateAccountKeys();
    const sealed = custody.seal("newuser", ownerWif, publicKeys.owner);
    expect(sealed.keyVersion).toBe(3);
    expect(sealed.nonce).toHaveLength(12);
    expect(sealed.authTag).toHaveLength(16);
    expect(Buffer.from(sealed.ciphertext).toString("utf8")).not.toContain(ownerWif);
    expect(custody.verify("newuser", sealed, publicKeys.owner)).toBe(true);
  });

  it("uses a fresh nonce for every record", () => {
    const custody = setup();
    const { ownerWif, publicKeys } = generateAccountKeys();
    const nonces = new Set(Array.from({ length: 50 }, () => Buffer.from(custody.seal("newuser", ownerWif, publicKeys.owner).nonce).toString("hex")));
    expect(nonces.size).toBe(50);
  });

  it("refuses to seal when the key does not match the public key going on chain (self-check)", () => {
    const custody = setup();
    const { ownerWif } = generateAccountKeys();
    const other = generateAccountKeys().publicKeys.owner;
    expect(() => custody.seal("newuser", ownerWif, other)).toThrow(CustodyError);
    try {
      custody.seal("newuser", ownerWif, other);
    } catch (error) {
      expect((error as CustodyError).kind).toBe("self-check-failed");
      expect(String((error as Error).message)).not.toContain(ownerWif);
    }
  });

  it("detects every kind of tampering", () => {
    const custody = setup();
    const { ownerWif, publicKeys } = generateAccountKeys();
    const sealed = custody.seal("newuser", ownerWif, publicKeys.owner);
    const variants: [string, SealedOwnerKey, string][] = [
      ["ciphertext bit", { ...sealed, ciphertext: flip(sealed.ciphertext, 5) }, "newuser"],
      ["auth tag bit", { ...sealed, authTag: flip(sealed.authTag) }, "newuser"],
      ["nonce bit", { ...sealed, nonce: flip(sealed.nonce) }, "newuser"],
      ["short tag", { ...sealed, authTag: sealed.authTag.slice(0, 12) }, "newuser"],
      ["truncated ciphertext", { ...sealed, ciphertext: sealed.ciphertext.slice(0, -1) }, "newuser"],
      ["another account (associated data)", sealed, "otheruser"],
      ["relabelled key version", { ...sealed, keyVersion: 2 }, "newuser"],
    ];
    for (const [name, variant, account] of variants) expect(custody.verify(account, variant, publicKeys.owner), name).toBe(false);
  });

  it("cannot open a record under another secret", () => {
    const { ownerWif, publicKeys } = generateAccountKeys();
    const sealed = setup().seal("newuser", ownerWif, publicKeys.owner);
    expect(setup().verify("newuser", sealed, publicKeys.owner)).toBe(false);
  });

  it("still opens records of an older key version while it stays listed (rotation)", () => {
    const v1 = secret();
    const { ownerWif, publicKeys } = generateAccountKeys();
    const sealed = setup(`1:${v1}`).seal("newuser", ownerWif, publicKeys.owner);
    expect(setup(`1:${v1},2:${secret()}`).verify("newuser", sealed, publicKeys.owner)).toBe(true);
    expect(setup(`2:${secret()}`).verify("newuser", sealed, publicKeys.owner)).toBe(false);
  });

  it("binds the account and the version into the associated data", () => {
    expect(associatedData("a", 1).equals(associatedData("a", 1))).toBe(true);
    expect(associatedData("a", 1).equals(associatedData("a", 2))).toBe(false);
    expect(associatedData("a", 1).equals(associatedData("b", 1))).toBe(false);
  });
});

describe("configuration", () => {
  it("is not configured without keys and refuses to seal", () => {
    const custody = createCustody({ readKeys: () => null, readEmailKey: () => null });
    expect(custody.status()).toBe("not-configured");
    const { ownerWif, publicKeys } = generateAccountKeys();
    expect(() => custody.seal("newuser", ownerWif, publicKeys.owner)).toThrow(CustodyError);
    expect(custody.emailFingerprintReady()).toBe(false);
    expect(() => custody.emailFingerprint("a@gmail.com")).toThrow(CustodyError);
  });

  it("reports malformed keys as invalid", () => {
    for (const bad of ["nonsense", "1:short", `0:${secret()}`, `1:${secret()},1:${secret()}`, `x:${secret()}`]) {
      expect(parseCustodyKeys(bad), bad).toBeNull();
      expect(setup(bad).status(), bad).toBe("invalid-key");
    }
    expect(parseCustodyKeys(`1:${secret()}, 2:${secret()}`)?.size).toBe(2);
  });
});

describe("emailFingerprint", () => {
  it("is a stable keyed hash: same input and key → same value; another key → another value", () => {
    const key = secret();
    const a = setup(undefined, key);
    expect(a.emailFingerprint("name@gmail.com")).toBe(setup(undefined, key).emailFingerprint("name@gmail.com"));
    expect(a.emailFingerprint("name@gmail.com")).toMatch(/^[0-9a-f]{64}$/);
    expect(a.emailFingerprint("name@gmail.com")).not.toBe(a.emailFingerprint("other@gmail.com"));
    expect(a.emailFingerprint("name@gmail.com")).not.toBe(setup().emailFingerprint("name@gmail.com"));
  });

  it("refuses a key that is not 32 bytes", () => {
    expect(setup(undefined, "c2hvcnQ=").emailFingerprintReady()).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { planAuthorityChange } from "@/domain/app-authority/app-authority";

import { createHash } from "node:crypto";

import { generateAccountKeys, imageChallengeDigest, isPublicKey, loadSigningKey, publicKeyOfWif, recoverSigningKey, transactionSigners, type HiveOperation } from "./index";
import { generateTestKey, recoverFromDigest } from "./testing";

describe("recoverSigningKey", () => {
  it("recovers the public key that signed the message", () => {
    const key = generateTestKey();
    expect(key.publicKey).toMatch(/^STM[1-9A-HJ-NP-Za-km-z]{50}$/);
    expect(recoverSigningKey("hello", key.sign("hello"))).toBe(key.publicKey);
  });

  it("accepts a 0x prefix and upper-case hex", () => {
    const key = generateTestKey();
    expect(recoverSigningKey("m", `0x${key.sign("m").toUpperCase()}`)).toBe(key.publicKey);
  });

  it("recovers a different key for a tampered message", () => {
    const key = generateTestKey();
    expect(recoverSigningKey("hellp", key.sign("hello"))).not.toBe(key.publicKey);
  });

  it("returns null for malformed signatures", () => {
    for (const bad of ["", "zz", "00".repeat(64), "g".repeat(130), "00".repeat(66)]) {
      expect(recoverSigningKey("m", bad), bad).toBeNull();
    }
  });
});

describe("transaction signing", () => {
  const unsigned = (operations: HiveOperation[]) => ({
    ref_block_num: 1,
    ref_block_prefix: 2,
    expiration: "2026-12-22T10:01:00",
    operations,
    extensions: [] as [],
  });

  it("signs a transaction whose signature recovers to the signing key", () => {
    const key = generateTestKey();
    const signingKey = loadSigningKey(key.wif);
    if (!signingKey) throw new Error("key");
    expect(signingKey.publicKey).toBe(key.publicKey);
    const { transaction, txId } = signingKey.signTransaction(
      unsigned([["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "like", json: "[]" }]]),
    );
    expect(transactionSigners(transaction)).toEqual({ txId, signers: [key.publicKey] });
  });

  it("serialises the authority update the app builds (account_update2 with only posting)", () => {
    const key = generateTestKey();
    const signingKey = loadSigningKey(key.wif);
    const plan = planAuthorityChange(
      "alice",
      { weightThreshold: 1, keyAuths: [[key.publicKey, 1]], accountAuths: [["peakd.app", 1]] },
      "hivebrapp",
      "grant",
    );
    if (!signingKey || plan.kind !== "update") throw new Error("setup");
    const { transaction } = signingKey.signTransaction(unsigned([plan.operation]));
    expect(transactionSigners(transaction).signers).toEqual([key.publicKey]);
  });

  it("refuses invalid keys and never serialises a key", () => {
    expect(loadSigningKey("not a key")).toBeNull();
    const key = generateTestKey();
    const signingKey = loadSigningKey(key.wif);
    expect(JSON.stringify(signingKey)).not.toContain(key.wif);
    expect(String(signingKey)).not.toContain(key.wif);
  });
});

describe("image upload signatures", () => {
  it("the challenge is sha256 of the ASCII prefix followed by the raw bytes", () => {
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]);
    const expected = createHash("sha256").update(Buffer.concat([Buffer.from("ImageSigningChallenge", "ascii"), Buffer.from(image)])).digest();
    expect(Buffer.from(imageChallengeDigest(image)).equals(expected)).toBe(true);
  });

  it("a loaded key signs that challenge and nothing else; the key itself never serialises", () => {
    const test = generateTestKey();
    const key = loadSigningKey(test.wif)!;
    const image = new Uint8Array([1, 2, 3]);
    const signature = key.signImageUpload(image);
    expect(recoverFromDigest(imageChallengeDigest(image), signature)).toBe(test.publicKey);
    expect(JSON.stringify(key)).not.toContain(test.wif);
  });
});

describe("account keys", () => {
  it("generates four independent valid keys and only the owner key as WIF", () => {
    const first = generateAccountKeys();
    const second = generateAccountKeys();
    const all = [...Object.values(first.publicKeys), ...Object.values(second.publicKeys)];
    expect(new Set(all).size).toBe(8);
    for (const key of all) expect(isPublicKey(key), key).toBe(true);
    expect(publicKeyOfWif(first.ownerWif)).toBe(first.publicKeys.owner);
    expect(Object.keys(first)).toEqual(["publicKeys", "ownerWif"]);
  });

  it("checks a public key's form and checksum", () => {
    const key = generateTestKey().publicKey;
    expect(isPublicKey(key)).toBe(true);
    // One changed character breaks the checksum (hive-tx's decoder alone does not notice).
    const tampered = key.slice(0, -1) + (key.endsWith("a") ? "b" : "a");
    for (const bad of [tampered, `TST${key.slice(3)}`, "STM", "", 7, null, "STM1111111111111111111111111111111114T1Anm"]) {
      expect(isPublicKey(bad), String(bad)).toBe(false);
    }
  });

  it("returns null for a WIF that is not a key", () => {
    expect(publicKeyOfWif("5notakey")).toBeNull();
  });

  it("serialises and signs create_claimed_account (hived FC_REFLECT field order) without error", () => {
    const signer = generateTestKey();
    const { publicKeys } = generateAccountKeys();
    const single = (key: string) => ({ weight_threshold: 1, account_auths: [], key_auths: [[key, 1]] });
    const operation: HiveOperation = [
      "create_claimed_account",
      {
        creator: "hivebrapp",
        new_account_name: "newuser",
        owner: single(publicKeys.owner),
        active: single(publicKeys.active),
        posting: { weight_threshold: 1, account_auths: [["hivebrapp", 1]], key_auths: [[publicKeys.posting, 1]] },
        memo_key: publicKeys.memo,
        json_metadata: "",
        extensions: [],
      },
    ];
    const key = loadSigningKey(signer.wif);
    const { transaction, txId } = key!.signTransaction({ ref_block_num: 1, ref_block_prefix: 2, expiration: "2026-12-23T10:01:00", operations: [operation], extensions: [] });
    expect(transactionSigners(transaction)).toEqual({ txId, signers: [signer.publicKey] });
  });
});

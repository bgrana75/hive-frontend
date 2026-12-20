import { describe, expect, it } from "vitest";

import { recoverSigningKey } from "./index";
import { generateTestKey } from "./testing";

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

import { describe, expect, it } from "vitest";

import { checkNewAccountName, foldLookAlikes, isReservedName } from "./account-name-policy";

describe("checkNewAccountName", () => {
  it("accepts ordinary names and normalises the input", () => {
    expect(checkNewAccountName("  @Maria-Silva ")).toEqual({ ok: true, name: "maria-silva" });
    for (const name of ["abc", "joao123", "a1b", "x".repeat(16)]) expect(checkNewAccountName(name), name).toEqual({ ok: true, name });
  });

  it("gives the chain's reason for names the chain refuses", () => {
    expect(checkNewAccountName("ab")).toEqual({ ok: false, reason: "too-short" });
    expect(checkNewAccountName("a".repeat(17))).toEqual({ ok: false, reason: "too-long" });
    expect(checkNewAccountName("1abc")).toEqual({ ok: false, reason: "bad-start" });
    expect(checkNewAccountName("-abc")).toEqual({ ok: false, reason: "bad-start" });
    expect(checkNewAccountName("abc-")).toEqual({ ok: false, reason: "bad-end" });
    expect(checkNewAccountName("ab_c")).toEqual({ ok: false, reason: "bad-characters" });
    expect(checkNewAccountName("joão")).toEqual({ ok: false, reason: "bad-characters" });
    expect(checkNewAccountName("abc.de")).toEqual({ ok: false, reason: "too-short" });
  });

  it("refuses what the chain allows but our policy does not", () => {
    expect(checkNewAccountName("alice.pay")).toEqual({ ok: false, reason: "has-dot" });
    expect(checkNewAccountName("hive--io")).toEqual({ ok: false, reason: "double-hyphen" });
  });

  it("refuses reserved names and their look-alikes", () => {
    for (const name of ["hivebrapp", "hive", "h1ve", "peakd", "peak-d", "p3akd", "ecency", "ec3ncy", "steemit", "hlve-io", "splinter1ands", "mengao", "rnengao"]) {
      expect(checkNewAccountName(name), name).toEqual({ ok: false, reason: "reserved" });
    }
  });

  it("refuses names containing a brand, exchange or scam word", () => {
    for (const name of ["hivebr-news", "binance-hive", "b1nance", "upbit-deposit", "my-support", "hive-official", "keychain-help", "hiveauth1", "suppor7-desk"]) {
      expect(checkNewAccountName(name), name).toEqual({ ok: false, reason: "reserved" });
    }
  });

  it("does not refuse names that merely start like a reserved one", () => {
    for (const name of ["hiveguy", "peakdesign", "ecenfan"]) expect(isReservedName(name), name).toBe(false);
  });
});

describe("foldLookAlikes", () => {
  it("folds digits and letter pairs that read like letters", () => {
    expect(foldLookAlikes("H1-ve.0rn")).toBe("hlveom");
    expect(foldLookAlikes("vvallet")).toBe("wallet");
  });
});

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AssetParseError, assetSchema, parseAsset, vestsToHp } from "./asset";

describe("parseAsset", () => {
  it.each([
    ["227945.374 HIVE", "HIVE", 3, "227945374", 227945.374],
    ["1.000 HBD", "HBD", 3, "1000", 1],
    ["0.000 HBD", "HBD", 3, "0", 0],
    ["174110743.123456 VESTS", "VESTS", 6, "174110743123456", 174110743.123456],
    ["-0.500 HIVE", "HIVE", 3, "-500", -0.5],
  ])("parses the legacy string %j", (raw, symbol, precision, units, amount) => {
    expect(parseAsset(raw)).toEqual({ symbol, precision, units, amount });
  });

  it.each([
    [{ amount: "227945374", precision: 3, nai: "@@000000021" }, "HIVE", "227945374", 227945.374],
    [{ amount: "1500", precision: 3, nai: "@@000000013" }, "HBD", "1500", 1.5],
    [{ amount: "1", precision: 3, nai: "@@000000013" }, "HBD", "1", 0.001],
    [{ amount: 42, precision: 3, nai: "@@000000021" }, "HIVE", "42", 0.042],
  ])("divides the asset object %j by 10^precision", (raw, symbol, units, amount) => {
    expect(parseAsset(raw)).toMatchObject({ symbol, units, amount });
  });

  it("uses precision 6 for VESTS: 10^6 units are one VESTS, not 1 000", () => {
    const vests = parseAsset({ amount: "1000000", precision: 6, nai: "@@000000037" });
    expect(vests).toEqual({ symbol: "VESTS", precision: 6, units: "1000000", amount: 1 });
  });

  it("gives the same result for both formats of the same value", () => {
    expect(parseAsset("353670023313.251247 VESTS")).toEqual(
      parseAsset({ amount: "353670023313251247", precision: 6, nai: "@@000000037" }),
    );
  });

  it("keeps units exact beyond Number.MAX_SAFE_INTEGER", () => {
    const raw = { amount: "353670023313251247", precision: 6, nai: "@@000000037" };
    const asset = parseAsset(raw);
    expect(asset.units).toBe("353670023313251247");
    expect(asset.amount).toBeCloseTo(353670023313.251247, 3);
  });

  it("accepts a legacy string with fewer decimals than the precision", () => {
    expect(parseAsset("5 HIVE")).toMatchObject({ units: "5000", amount: 5 });
  });

  it.each([
    ["1.0000 HIVE", "3 decimal places"],
    ["1.000 STEEM", "unknown symbol"],
    ["HIVE 1.000", "expected"],
    ["", "expected"],
    [{ amount: "1000", precision: 6, nai: "@@000000021" }, "precision is 3"],
    [{ amount: "1000", precision: 3, nai: "@@000000099" }, "unknown nai"],
    [{ amount: "1.5", precision: 3, nai: "@@000000021" }, "expected { amount"],
    [null, "expected { amount"],
    [1.5, "expected { amount"],
  ])("rejects %j", (raw, reason) => {
    expect(() => parseAsset(raw)).toThrow(AssetParseError);
    expect(() => parseAsset(raw)).toThrow(reason);
  });
});

describe("assetSchema", () => {
  it("parses inside a response schema", () => {
    const schema = z.object({ balance: assetSchema });
    expect(schema.parse({ balance: "1.234 HBD" }).balance).toMatchObject({
      symbol: "HBD",
      amount: 1.234,
    });
  });

  it("reports an invalid asset as a validation issue", () => {
    const result = z.object({ balance: assetSchema }).safeParse({ balance: "nope" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["balance"]);
  });
});

describe("vestsToHp", () => {
  it("divides by the VESTS-per-HIVE rate (never multiplies)", () => {
    expect(vestsToHp(2_000_000, 2_000)).toBe(1_000);
    expect(vestsToHp(1597.763396, 1597.763396)).toBe(1);
  });

  it("gives 0 for a missing rate or a bad amount", () => {
    expect(vestsToHp(1_000, 0)).toBe(0);
    expect(vestsToHp(Number.NaN, 2_000)).toBe(0);
  });
});

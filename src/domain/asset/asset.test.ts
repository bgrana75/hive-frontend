import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AssetParseError, assetSchema, decimalTextToUnits, formatAsset, formatUnits, formatUnitsForDisplay, parseAmountInput, parseAsset, precisionOf, unitsOf } from "./asset";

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

describe("exact amounts", () => {
  it("formats integer units with the asset's places, never through a float", () => {
    expect(formatUnits(BigInt(1500), 3)).toBe("1.500");
    expect(formatUnits(BigInt(1), 3)).toBe("0.001");
    expect(formatUnits(BigInt(0), 6)).toBe("0.000000");
    expect(formatUnits(BigInt(-500), 3)).toBe("-0.500");
    // Beyond Number.MAX_SAFE_INTEGER: still exact.
    expect(formatUnits(BigInt("123456789012345678901"), 6)).toBe("123456789012345.678901");
  });

  it("writes the chain's asset text: 3 places for HIVE and HBD, 6 for VESTS", () => {
    expect(formatAsset(BigInt(1000), "HIVE")).toBe("1.000 HIVE");
    expect(formatAsset(BigInt(1), "HBD")).toBe("0.001 HBD");
    expect(formatAsset(BigInt(1), "VESTS")).toBe("0.000001 VESTS");
    expect(precisionOf("VESTS")).toBe(6);
    expect(unitsOf(parseAsset("12.345 HIVE"))).toBe(BigInt(12345));
  });

  it("round-trips: parse(format(units)) gives the same units", () => {
    for (const units of [0, 1, 999, 1000, 1001, 123456789]) {
      expect(parseAsset(formatAsset(BigInt(units), "HBD")).units).toBe(String(units));
    }
  });

  it("groups thousands for display", () => {
    expect(formatUnitsForDisplay(BigInt(1234500), 3, "en")).toBe("1,234.500");
    expect(formatUnitsForDisplay(BigInt(-1234500), 3, "en")).toBe("-1,234.500");
    expect(formatUnitsForDisplay(BigInt(5), 3, "en")).toBe("0.005");
  });
});

describe("parseAmountInput", () => {
  it.each([
    ["1", 1000],
    ["1.5", 1500],
    ["1.500", 1500],
    ["0.001", 1],
    [".5", 500],
    [" 2.25 ", 2250],
    ["10.", 10000],
    ["1000000", 1000000000],
  ])("reads %j as exact units", (text, units) => {
    expect(parseAmountInput(text, 3)).toEqual({ ok: true, units: BigInt(units) });
  });

  it("never rounds: more decimals than the asset has is refused", () => {
    expect(parseAmountInput("1.0001", 3)).toEqual({ ok: false, error: "precision" });
    expect(parseAmountInput("0.0005", 3)).toEqual({ ok: false, error: "precision" });
    expect(parseAmountInput("1.000001", 6)).toEqual({ ok: true, units: BigInt(1000001) });
    expect(parseAmountInput("1.0000001", 6)).toEqual({ ok: false, error: "precision" });
  });

  it.each(["-1", "+1", "1,5", "1e3", "abc", "1.2.3", "Infinity", "0x10", "1 000", "."])("refuses %j", (text) => {
    expect(parseAmountInput(text, 3)).toEqual({ ok: false, error: "format" });
  });

  it("refuses empty and zero", () => {
    expect(parseAmountInput("  ", 3)).toEqual({ ok: false, error: "empty" });
    expect(parseAmountInput("0", 3)).toEqual({ ok: false, error: "zero" });
    expect(parseAmountInput("0.000", 3)).toEqual({ ok: false, error: "zero" });
  });

  it("does not suffer float surprises (0.1 + 0.2)", () => {
    const a = parseAmountInput("0.1", 3);
    const b = parseAmountInput("0.2", 3);
    expect(a.ok && b.ok && formatUnits(a.units + b.units, 3)).toBe("0.300");
  });
});

describe("decimalTextToUnits", () => {
  it("reads HafSQL numeric text exactly", () => {
    expect(decimalTextToUnits("1626.488851", 6)).toBe(BigInt(1626488851));
    expect(decimalTextToUnits("106902", 6)).toBe(BigInt(106902000000));
    expect(decimalTextToUnits("12.5", 3)).toBe(BigInt(12500));
    expect(decimalTextToUnits("0.001", 3)).toBe(BigInt(1));
    expect(decimalTextToUnits("123456789012345.678901", 6)).toBe(BigInt("123456789012345678901"));
  });

  it("refuses text that is not a decimal amount", () => {
    expect(() => decimalTextToUnits("1e3", 3)).toThrow(AssetParseError);
    expect(() => decimalTextToUnits("", 3)).toThrow(AssetParseError);
  });
});

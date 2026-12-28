import { hpToVests, type VestingRatio, vestsToHp } from "@/domain/asset/asset";
import { describe, expect, it } from "vitest";

import { amountOf, formatAmount, formatAmountCompact, formatAmountWithSymbol, historyOpTypes, isHistoryCursor, isHistoryFilter, manaDisplay, memoOf, POWER_DOWN_WEEKS, powerDownInstalments, powerDownSchedule } from "./wallet";

/** The chain's totals on 2026-12-09 (hafsql-hive skill §4): 221 098 810.164 HIVE over 353 670 023 313.251247 VESTS. */
const RATIO: VestingRatio = { fundUnits: "221098810164", sharesUnits: "353670023313251247" };
/** A simple ratio for hand-checked numbers: 2 000 VESTS per HIVE. */
const EVEN: VestingRatio = { fundUnits: "1000", sharesUnits: "2000000000" };

describe("VESTS ↔ HP", () => {
  it("converts with integer maths in the right units (milli-HIVE ↔ micro-VESTS)", () => {
    // 2 000 VESTS = 1 HP.
    expect(vestsToHp(BigInt(2_000_000_000), EVEN)).toBe(BigInt(1000));
    expect(hpToVests(BigInt(1000), EVEN)).toBe(BigInt(2_000_000_000));
    // 174 110 743 VESTS ≈ 108 846.313 HP at the 2026-12-09 price (≈ 1599.6 VESTS per HIVE).
    const hp = vestsToHp(BigInt("174110743000000"), RATIO);
    expect(hp).toBe(BigInt(108846313));
  });

  it("floors both ways, so a conversion never promises more than exists", () => {
    // 1 micro-VESTS is worth far less than 0.001 HP: 0.
    expect(vestsToHp(BigInt(1), RATIO)).toBe(BigInt(0));
    // 0.001 HP is 1.5996… VESTS: floored to the micro-VESTS.
    expect(hpToVests(BigInt(1), RATIO)).toBe(BigInt(1599601));
    // HP → VESTS → HP never grows.
    for (const hp of [1, 999, 1000, 123456789]) {
      expect(vestsToHp(hpToVests(BigInt(hp), RATIO), RATIO) <= BigInt(hp)).toBe(true);
    }
  });

  it("returns 0 for an empty ratio instead of dividing by zero", () => {
    expect(vestsToHp(BigInt(5), { fundUnits: "1", sharesUnits: "0" })).toBe(BigInt(0));
    expect(hpToVests(BigInt(5), { fundUnits: "0", sharesUnits: "1" })).toBe(BigInt(0));
  });
});

describe("amountOf", () => {
  it("carries exact units; the text is grouped with 3 places in the reader's locale", () => {
    expect(amountOf(BigInt(1234567), "HIVE")).toEqual({ units: "1234567", symbol: "HIVE" });
    expect(formatAmount(amountOf(BigInt(1234567), "HIVE"), "en")).toBe("1,234.567");
    expect(formatAmount(amountOf(BigInt(1234567), "HIVE"), "pt-BR")).toBe("1.234,567");
    expect(formatAmountWithSymbol(amountOf(BigInt(0), "HP"), "en")).toBe("0.000 HP");
  });
});

describe("power-down", () => {
  it("rounds the weekly rate up (HF21), so an uneven total is 13 payments with a smaller last one", () => {
    const instalments = powerDownInstalments(BigInt(1_300_000_005));
    expect(instalments).toHaveLength(POWER_DOWN_WEEKS);
    expect(instalments.slice(0, 12).every((value) => value === BigInt(100_000_001))).toBe(true);
    expect(instalments[12]).toBe(BigInt(99_999_993));
    expect(instalments.reduce((sum, value) => sum + value, BigInt(0))).toBe(BigInt(1_300_000_005));
  });

  it("matches the rate the chain set for a live power down", () => {
    // @theycallmedan, condenser_api.get_accounts 2026-12-22: to_withdraw and vesting_withdraw_rate.
    expect(powerDownInstalments(BigInt("828899863490797"))[0]).toBe(BigInt("63761527960831"));
  });

  it("is exactly 13 payments when the total divides evenly", () => {
    expect(powerDownInstalments(BigInt(13_000_000))).toEqual(Array(13).fill(BigInt(1_000_000)));
  });

  it("pays at least 1 micro-VESTS a week for a tiny total, and nothing for zero", () => {
    expect(powerDownInstalments(BigInt(7))).toEqual(Array(7).fill(BigInt(1)));
    expect(powerDownInstalments(BigInt(0))).toEqual([]);
  });

  it("schedules weekly payments from a week after the start, in HP", () => {
    const schedule = powerDownSchedule(BigInt(26_000_000_000), EVEN, new Date("2026-12-22T00:00:00Z"));
    expect(schedule).toHaveLength(13);
    expect(schedule[0]).toEqual({ at: "2026-12-29T00:00:00.000Z", hp: { units: "1000", symbol: "HP" } });
    expect(schedule[12].at).toBe("2027-03-23T00:00:00.000Z");
  });
});

describe("memoOf", () => {
  it("tells none, encrypted and plain text apart", () => {
    expect(memoOf("")).toEqual({ kind: "none" });
    expect(memoOf("   ")).toEqual({ kind: "none" });
    expect(memoOf(null)).toEqual({ kind: "none" });
    expect(memoOf("#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c")).toEqual({ kind: "encrypted" });
    expect(memoOf("#1 fan")).toEqual({ kind: "text", text: "#1 fan" });
    expect(memoOf("<script>alert(1)</script>")).toEqual({ kind: "text", text: "<script>alert(1)</script>" });
  });
});

describe("manaDisplay", () => {
  it("gives the percent with one decimal and the hours until full", () => {
    expect(manaDisplay(50, 100, 5 * 86_400)).toEqual({ percent: 50, hoursToFull: 60 });
    expect(manaDisplay(100, 100, 5 * 86_400)).toEqual({ percent: 100, hoursToFull: 0 });
    expect(manaDisplay(0, 0, 5 * 86_400)).toEqual({ percent: 0, hoursToFull: 0 });
    expect(manaDisplay(99.95, 100, 5 * 86_400).percent).toBe(100);
  });
});

describe("history filters", () => {
  it("reads every financial type for 'all' and only its own for a filter", () => {
    expect(historyOpTypes("transfers")).toEqual([2]);
    expect(historyOpTypes("all").sort((a, b) => a - b)).toEqual([2, 3, 4, 32, 33, 34, 39, 40, 51, 52, 55, 56, 59, 62, 63, 64]);
    expect(isHistoryFilter("savings")).toBe(true);
    expect(isHistoryFilter("market")).toBe(false);
  });

  it("accepts only positive integer cursors", () => {
    expect(isHistoryCursor("5637686")).toBe(true);
    expect(isHistoryCursor("0")).toBe(false);
    expect(isHistoryCursor("-1")).toBe(false);
    expect(isHistoryCursor("1; drop")).toBe(false);
    expect(isHistoryCursor(5)).toBe(false);
  });
});

describe("formatAmountCompact", () => {
  it("is compact from 1,000 up and keeps small amounts' decimals", () => {
    expect(formatAmountCompact({ units: "98733334303", symbol: "HP" }, "en")).toBe("98.7M HP");
    expect(formatAmountCompact({ units: "197100000", symbol: "HBD" }, "en")).toBe("197.1K HBD");
    expect(formatAmountCompact({ units: "540000", symbol: "HBD" }, "en")).toBe("540 HBD");
    expect(formatAmountCompact({ units: "1", symbol: "HBD" }, "en")).toBe("0.001 HBD");
    expect(formatAmountCompact({ units: "164383", symbol: "HBD" }, "pt-BR")).toBe("164,383 HBD");
  });
});

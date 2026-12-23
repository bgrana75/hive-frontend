import { type VestingRatio } from "@/domain/asset/asset";
import { describe, expect, it } from "vitest";

import {
  cancelSavingsWithdrawOperation,
  checkAmount,
  checkHpAmount,
  checkMemo,
  checkRecipient,
  delegateOperation,
  isKnownExchange,
  MAX_MEMO_BYTES,
  needsExchangeMemoWarning,
  nextSavingsRequestId,
  powerDownOperation,
  powerUpOperation,
  savingsDepositOperation,
  savingsWithdrawOperation,
  transferOperation,
} from "./wallet-operation";

const EVEN: VestingRatio = { fundUnits: "1000", sharesUnits: "2000000000" };

describe("operation JSON (exact)", () => {
  it("transfer", () => {
    expect(transferOperation("alice", "bob", BigInt(1000), "HIVE", "thanks")).toEqual([
      "transfer",
      { from: "alice", to: "bob", amount: "1.000 HIVE", memo: "thanks" },
    ]);
    expect(transferOperation("alice", "bob", BigInt(1), "HBD", "")).toEqual(["transfer", { from: "alice", to: "bob", amount: "0.001 HBD", memo: "" }]);
    expect(JSON.stringify(transferOperation("alice", "bob", BigInt(123456789), "HBD", ""))).toBe(
      '["transfer",{"from":"alice","to":"bob","amount":"123456.789 HBD","memo":""}]',
    );
  });

  it("power up to self and to another account", () => {
    expect(powerUpOperation("alice", "alice", BigInt(10500))).toEqual(["transfer_to_vesting", { from: "alice", to: "alice", amount: "10.500 HIVE" }]);
    expect(powerUpOperation("alice", "carol", BigInt(1))).toEqual(["transfer_to_vesting", { from: "alice", to: "carol", amount: "0.001 HIVE" }]);
  });

  it("power down with 6-place VESTS, and cancel with zero", () => {
    expect(powerDownOperation("alice", BigInt(1_234_567_890))).toEqual(["withdraw_vesting", { account: "alice", vesting_shares: "1234.567890 VESTS" }]);
    expect(powerDownOperation("alice", BigInt(0))).toEqual(["withdraw_vesting", { account: "alice", vesting_shares: "0.000000 VESTS" }]);
    expect(powerDownOperation("alice", BigInt(1))).toEqual(["withdraw_vesting", { account: "alice", vesting_shares: "0.000001 VESTS" }]);
  });

  it("delegate sets the new total; remove is zero", () => {
    expect(delegateOperation("alice", "bob", BigInt(2_000_000_000))).toEqual([
      "delegate_vesting_shares",
      { delegator: "alice", delegatee: "bob", vesting_shares: "2000.000000 VESTS" },
    ]);
    expect(delegateOperation("alice", "bob", BigInt(0))).toEqual([
      "delegate_vesting_shares",
      { delegator: "alice", delegatee: "bob", vesting_shares: "0.000000 VESTS" },
    ]);
  });

  it("savings deposit, withdraw and cancel", () => {
    expect(savingsDepositOperation("alice", "alice", BigInt(5000), "HBD", "")).toEqual([
      "transfer_to_savings",
      { from: "alice", to: "alice", amount: "5.000 HBD", memo: "" },
    ]);
    expect(savingsWithdrawOperation("alice", "alice", BigInt(2500), "HIVE", 1798000000, "")).toEqual([
      "transfer_from_savings",
      { from: "alice", request_id: 1798000000, to: "alice", amount: "2.500 HIVE", memo: "" },
    ]);
    expect(cancelSavingsWithdrawOperation("alice", 7)).toEqual(["cancel_transfer_from_savings", { from: "alice", request_id: 7 }]);
  });
});

describe("nextSavingsRequestId", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const seconds = Math.floor(now.getTime() / 1000);

  it("uses the current second, stepping past ids already pending", () => {
    expect(nextSavingsRequestId([], now)).toBe(seconds);
    expect(nextSavingsRequestId([seconds, seconds + 1], now)).toBe(seconds + 2);
    expect(nextSavingsRequestId([1, 2, 3], now)).toBe(seconds);
  });

  it("stays a uint32", () => {
    const id = nextSavingsRequestId([], new Date(8_000_000_000_000));
    expect(id).toBeGreaterThanOrEqual(0);
    expect(id).toBeLessThan(2 ** 32);
  });
});

describe("checkRecipient", () => {
  it("normalises what was typed", () => {
    expect(checkRecipient(" @Bob ", "alice", { allowSelf: false })).toEqual({ name: "bob", error: null });
  });

  it("refuses empty, invalid names and (for transfers) yourself", () => {
    expect(checkRecipient("", "alice", { allowSelf: false }).error).toBe("empty");
    expect(checkRecipient("ab", "alice", { allowSelf: false }).error).toBe("invalid");
    expect(checkRecipient("bob!", "alice", { allowSelf: false }).error).toBe("invalid");
    expect(checkRecipient("a-very-long-account-name", "alice", { allowSelf: false }).error).toBe("invalid");
    expect(checkRecipient("1bob", "alice", { allowSelf: false }).error).toBe("invalid");
    expect(checkRecipient("alice", "alice", { allowSelf: false }).error).toBe("self");
    expect(checkRecipient("alice", "alice", { allowSelf: true }).error).toBeNull();
  });
});

describe("checkAmount", () => {
  const balance = BigInt(10_000); // 10.000

  it("accepts up to the balance, exactly", () => {
    expect(checkAmount("10", balance)).toEqual({ units: BigInt(10_000), error: null });
    expect(checkAmount("10.000", balance)).toEqual({ units: BigInt(10_000), error: null });
    expect(checkAmount("0.001", balance)).toEqual({ units: BigInt(1), error: null });
  });

  it("refuses one unit over the balance", () => {
    expect(checkAmount("10.001", balance).error).toBe("exceeds");
  });

  it("refuses more than 3 decimals instead of rounding", () => {
    expect(checkAmount("1.0005", balance).error).toBe("precision");
    expect(checkAmount("9.9999", balance).error).toBe("precision");
  });

  it("refuses empty, zero and junk", () => {
    expect(checkAmount("", balance).error).toBe("empty");
    expect(checkAmount("0", balance).error).toBe("zero");
    expect(checkAmount("-1", balance).error).toBe("format");
    expect(checkAmount("1e2", balance).error).toBe("format");
  });
});

describe("checkHpAmount", () => {
  it("converts HP to VESTS (floored) and checks the VESTS against the limit", () => {
    expect(checkHpAmount("1", EVEN, BigInt(2_000_000_000))).toEqual({ vests: BigInt(2_000_000_000), hp: BigInt(1000), error: null });
    expect(checkHpAmount("1.001", EVEN, BigInt(2_000_000_000)).error).toBe("exceeds");
    expect(checkHpAmount("1.0001", EVEN, BigInt(2_000_000_000)).error).toBe("precision");
  });

  it("refuses an amount worth no VESTS at all", () => {
    expect(checkHpAmount("0.001", { fundUnits: "1000000000", sharesUnits: "1" }, BigInt(10)).error).toBe("zero");
  });
});

describe("memo and exchanges", () => {
  it("limits the memo by bytes, not characters", () => {
    expect(checkMemo("a".repeat(MAX_MEMO_BYTES))).toBeNull();
    expect(checkMemo("a".repeat(MAX_MEMO_BYTES + 1))).toBe("too-long");
    expect(checkMemo("é".repeat(1024))).toBe("too-long");
  });

  it("warns for a known exchange without a memo only", () => {
    expect(isKnownExchange("binance-hot")).toBe(true);
    expect(needsExchangeMemoWarning("binance-hot", "  ")).toBe(true);
    expect(needsExchangeMemoWarning("binance-hot", "12345")).toBe(false);
    expect(needsExchangeMemoWarning("bob", "")).toBe(false);
  });
});

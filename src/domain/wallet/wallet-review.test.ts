import { type VestingRatio } from "@/domain/asset/asset";
import { describe, expect, it } from "vitest";

import {
  cancelSavingsWithdrawOperation,
  delegateOperation,
  powerDownOperation,
  powerUpOperation,
  savingsDepositOperation,
  savingsWithdrawOperation,
  transferOperation,
} from "./wallet-operation";
import { reviewOf } from "./wallet-review";

const EVEN: VestingRatio = { fundUnits: "1000", sharesUnits: "2000000000" };

describe("reviewOf: what the user confirms is read from the operation itself", () => {
  it("transfer: from, to, amount, memo; public memo and irreversible", () => {
    expect(reviewOf(transferOperation("alice", "bob", BigInt(1234567), "HBD", "for the pizza"), EVEN, "en")).toEqual({
      action: "transfer",
      rows: [
        { label: "from", value: "@alice" },
        { label: "to", value: "@bob" },
        { label: "amount", value: "1,234.567 HBD" },
        { label: "memo", value: "for the pizza" },
      ],
      notes: ["memo-public", "irreversible", "active-key"],
      values: { weeks: 13, days: 0 },
    });
  });

  it("transfer without memo has no memo row or memo note", () => {
    const review = reviewOf(transferOperation("alice", "bob", BigInt(1), "HIVE", ""), EVEN, "en");
    expect(review.rows.map((row) => row.label)).toEqual(["from", "to", "amount"]);
    expect(review.notes).toEqual(["irreversible", "active-key"]);
  });

  it("power up: to self is not irreversible-to-someone-else; to another account is", () => {
    expect(reviewOf(powerUpOperation("alice", "alice", BigInt(1000)), EVEN, "en").notes).toEqual(["power-up-locked", "active-key"]);
    expect(reviewOf(powerUpOperation("alice", "carol", BigInt(1000)), EVEN, "en").notes).toEqual(["power-up-locked", "irreversible", "active-key"]);
  });

  it("power down: total in HP, the weekly instalment, the exact VESTS, the 13 weeks; replacing a running one", () => {
    const review = reviewOf(powerDownOperation("alice", BigInt(26_000_000_000)), EVEN, "en", { poweringDown: true });
    expect(review.action).toBe("power-down");
    expect(review.rows).toEqual([
      { label: "account", value: "@alice" },
      { label: "amount", value: "13.000 HP" },
      { label: "weekly", value: "1.000 HP" },
      { label: "vests", value: "26000.000000 VESTS" },
    ]);
    expect(review.notes).toEqual(["power-down-weeks", "power-down-replaces", "active-key"]);
  });

  it("power down of 0 VESTS is a cancel", () => {
    expect(reviewOf(powerDownOperation("alice", BigInt(0)), EVEN, "en")).toMatchObject({ action: "power-down-cancel", notes: ["power-down-cancel", "active-key"] });
  });

  it("delegation: the new total; lowering one mentions the 5-day return", () => {
    const raise = reviewOf(delegateOperation("alice", "bob", BigInt(4_000_000_000)), EVEN, "en", { currentDelegationVests: "2000000000" });
    expect(raise.rows).toContainEqual({ label: "amount", value: "2.000 HP" });
    expect(raise.notes).toEqual(["delegation-total", "active-key"]);
    const lower = reviewOf(delegateOperation("alice", "bob", BigInt(1_000_000_000)), EVEN, "en", { currentDelegationVests: "2000000000" });
    expect(lower.notes).toEqual(["delegation-total", "delegation-return", "active-key"]);
    expect(lower.values.days).toBe(5);
    expect(reviewOf(delegateOperation("alice", "bob", BigInt(0)), EVEN, "en")).toMatchObject({ action: "delegate-remove", notes: ["delegation-return", "active-key"] });
  });

  it("savings: the 3-day delay; to another account is irreversible", () => {
    const own = reviewOf(savingsDepositOperation("alice", "alice", BigInt(5000), "HBD", ""), EVEN, "en");
    expect(own).toMatchObject({ action: "savings-deposit", notes: ["savings-delay", "active-key"], values: { days: 3 } });
    const other = reviewOf(savingsWithdrawOperation("alice", "bob", BigInt(5000), "HIVE", 9, ""), EVEN, "en");
    expect(other).toMatchObject({ action: "savings-withdraw", notes: ["savings-delay", "irreversible", "active-key"] });
    expect(reviewOf(cancelSavingsWithdrawOperation("alice", 9), EVEN, "en")).toMatchObject({
      action: "savings-cancel",
      rows: [
        { label: "account", value: "@alice" },
        { label: "request", value: "9" },
      ],
    });
  });
});

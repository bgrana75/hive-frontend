import { type VestingRatio } from "@/domain/asset/asset";
import { describe, expect, it } from "vitest";

import { toHistoryEntry, type HistoryRow } from "./wallet-history";

/** Bodies as hafsql.haf_operations returns them (`body.value`), copied from the public node 2026-12-22. */
const asset = (amount: string, nai: string, precision: number) => ({ nai, amount, precision });
const HIVE = (amount: string) => asset(amount, "@@000000021", 3);
const HBD = (amount: string) => asset(amount, "@@000000013", 3);
const VESTS = (amount: string) => asset(amount, "@@000000037", 6);

const EVEN: VestingRatio = { fundUnits: "1000", sharesUnits: "2000000000" };
const context = { account: "gtg", ratio: EVEN };
const row = (opTypeId: number, body: unknown): HistoryRow => ({ seq: "42", opTypeId, at: new Date("2026-12-20T09:06:42Z"), body });

describe("toHistoryEntry", () => {
  it("shows a transfer in, with its memo as text and the sender as counterpart", () => {
    const entry = toHistoryEntry(row(2, { to: "gtg", from: "hivesuite.app", memo: "<b>hi</b>", amount: HIVE("2") }), context);
    expect(entry).toMatchObject({
      id: "42",
      kind: "transfer-in",
      at: "2026-12-20T09:06:42.000Z",
      counterpart: { name: "hivesuite.app", profileUrl: "/@hivesuite.app" },
      amounts: [{ units: "2", symbol: "HIVE", sign: "in" }],
      memo: { kind: "text", text: "<b>hi</b>" },
    });
  });

  it("shows a transfer out with an encrypted memo as encrypted", () => {
    const entry = toHistoryEntry(
      row(2, { to: "bob", from: "gtg", memo: "#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c", amount: HBD("53750") }),
      context,
    );
    expect(entry).toMatchObject({ kind: "transfer-out", counterpart: { name: "bob" }, amounts: [{ units: "53750", symbol: "HBD", sign: "out" }], memo: { kind: "encrypted" } });
  });

  it("tells power ups to self, sent and received apart", () => {
    expect(toHistoryEntry(row(3, { from: "gtg", to: "gtg", amount: HIVE("1000") }), context)).toMatchObject({ kind: "power-up", counterpart: null });
    expect(toHistoryEntry(row(3, { from: "gtg", to: "guest4test", amount: HIVE("100") }), context)).toMatchObject({
      kind: "power-up-sent",
      counterpart: { name: "guest4test" },
      amounts: [{ units: "100", symbol: "HIVE", sign: "out" }],
    });
    expect(toHistoryEntry(row(3, { from: "gandalf", to: "gtg", amount: HIVE("1234") }), context)).toMatchObject({ kind: "power-up-received" });
  });

  it("shows VESTS as HP at the given share price", () => {
    const entry = toHistoryEntry(row(4, { account: "gtg", vesting_shares: VESTS("26000000000") }), context);
    expect(entry).toMatchObject({ kind: "power-down-start", amounts: [{ units: "13000", symbol: "HP" }] });
    expect(toHistoryEntry(row(4, { account: "gtg", vesting_shares: VESTS("0") }), context)).toMatchObject({ kind: "power-down-cancel", amounts: [] });
  });

  it("shows power-down payments, own and routed", () => {
    const own = { from_account: "gtg", to_account: "gtg", withdrawn: VESTS("17172828"), deposited: HIVE("8") };
    expect(toHistoryEntry(row(56, own), context)).toMatchObject({ kind: "power-down-payment", counterpart: null, amounts: [{ units: "8", symbol: "HIVE", sign: "in" }] });
    const routedIn = { ...own, from_account: "thefault" };
    expect(toHistoryEntry(row(56, routedIn), context)).toMatchObject({ kind: "power-down-received", counterpart: { name: "thefault" } });
  });

  it("shows delegations from both sides, and removals", () => {
    expect(toHistoryEntry(row(40, { delegatee: "gtg", delegator: "tobywalter", vesting_shares: VESTS("2000000000") }), context)).toMatchObject({
      kind: "delegation-received",
      counterpart: { name: "tobywalter" },
      amounts: [{ units: "1000", symbol: "HP", sign: "none" }],
    });
    expect(toHistoryEntry(row(40, { delegatee: "gtg", delegator: "twicejoy", vesting_shares: VESTS("0") }), context)).toMatchObject({
      kind: "delegation-ended",
      amounts: [],
    });
    expect(toHistoryEntry(row(40, { delegatee: "bob", delegator: "gtg", vesting_shares: VESTS("0") }), context)).toMatchObject({ kind: "delegate-remove" });
    expect(toHistoryEntry(row(62, { account: "gtg", vesting_shares: VESTS("4000000000") }), context)).toMatchObject({
      kind: "delegation-returned",
      amounts: [{ units: "2000", symbol: "HP", sign: "in" }],
    });
  });

  it("shows savings: deposit, request, cancel, completion, interest", () => {
    expect(toHistoryEntry(row(32, { to: "gtg", from: "gtg", memo: "", amount: HBD("1000") }), context)).toMatchObject({
      kind: "savings-deposit",
      counterpart: null,
      amounts: [{ sign: "none" }],
    });
    expect(toHistoryEntry(row(32, { to: "gtg", from: "guest4test1", memo: "test cli 01", amount: HIVE("1") }), context)).toMatchObject({
      kind: "savings-deposit-received",
      counterpart: { name: "guest4test1" },
      memo: { kind: "text", text: "test cli 01" },
    });
    expect(toHistoryEntry(row(33, { to: "gtg", from: "gtg", memo: "", amount: HBD("1"), request_id: 1 }), context)).toMatchObject({
      kind: "savings-withdraw-request",
    });
    expect(toHistoryEntry(row(34, { from: "gtg", request_id: 1 }), context)).toMatchObject({ kind: "savings-withdraw-cancel", amounts: [] });
    expect(toHistoryEntry(row(59, { to: "gtg", from: "gtg", memo: "", amount: HBD("1"), request_id: 1 }), context)).toMatchObject({
      kind: "savings-withdraw-done",
      amounts: [{ units: "1", symbol: "HBD", sign: "in" }],
    });
    expect(toHistoryEntry(row(55, { owner: "gtg", interest: HBD("25"), is_saved_into_hbd_balance: false }), context)).toMatchObject({
      kind: "interest",
      amounts: [{ units: "25", symbol: "HBD", sign: "in" }],
    });
  });

  it("shows rewards with only their non-zero parts, linked to the post", () => {
    const claim = { account: "gtg", reward_hbd: HBD("0"), reward_hive: HIVE("0"), reward_vests: VESTS("2000000000") };
    expect(toHistoryEntry(row(39, claim), context)).toMatchObject({ kind: "claim", amounts: [{ units: "1000", symbol: "HP", sign: "in" }] });
    const author = { author: "gtg", permlink: "re-x", hbd_payout: HBD("0"), hive_payout: HIVE("335"), vesting_payout: VESTS("4000000000") };
    expect(toHistoryEntry(row(51, author), context)).toMatchObject({
      kind: "author-reward",
      amounts: [{ units: "335", symbol: "HIVE" }, { units: "2000", symbol: "HP" }],
      postUrl: "/@gtg/re-x",
    });
    const curation = { author: "hbd.funder", reward: VESTS("2000000000"), curator: "gtg", permlink: "p" };
    expect(toHistoryEntry(row(52, curation), context)).toMatchObject({ kind: "curation-reward", postUrl: "/@hbd.funder/p" });
  });

  it("shows a beneficiary reward to the beneficiary only", () => {
    const op = { author: "daily-trending", permlink: "p", benefactor: "gtg", hbd_payout: HBD("0"), hive_payout: HIVE("189"), vesting_payout: VESTS("0") };
    expect(toHistoryEntry(row(63, op), context)).toMatchObject({ kind: "beneficiary-reward", counterpart: { name: "daily-trending" } });
    expect(toHistoryEntry(row(63, { ...op, author: "gtg", benefactor: "gandalf" }), context)).toBeNull();
  });

  it("leaves out unknown types and malformed bodies", () => {
    expect(toHistoryEntry(row(0, { voter: "gtg" }), context)).toBeNull();
    expect(toHistoryEntry(row(2, { to: "gtg", from: "x", amount: "nonsense" }), context)).toBeNull();
    expect(toHistoryEntry(row(2, null), context)).toBeNull();
  });
});

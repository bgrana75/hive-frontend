import { type VestingRatio } from "@/domain/asset/asset";
import { describe, expect, it } from "vitest";

import { toHistoryEntry, type HistoryRow } from "./wallet-history";

/** Bodies as hafsql.haf_operations returns them (`body.value`), copied from the public node 2026-12-22. */
const asset = (amount: string, nai: string, precision: number) => ({ nai, amount, precision });
const HIVE = (amount: string) => asset(amount, "@@000000021", 3);
const HBD = (amount: string) => asset(amount, "@@000000013", 3);
const VESTS = (amount: string) => asset(amount, "@@000000037", 6);

const EVEN: VestingRatio = { fundUnits: "1000", sharesUnits: "2000000000" };
const context = { account: "gtg", ratio: EVEN, locale: "en" };
const row = (opTypeId: number, body: unknown): HistoryRow => ({ seq: "42", opTypeId, at: new Date("2026-12-20T09:06:42Z"), body });

describe("toHistoryEntry", () => {
  it("shows a transfer in, with its memo as text and the sender as counterpart", () => {
    const entry = toHistoryEntry(row(2, { to: "gtg", from: "hivesuite.app", memo: "<b>hi</b>", amount: HIVE("2") }), context);
    expect(entry).toMatchObject({
      id: "42",
      kind: "transfer-in",
      at: "2026-12-20T09:06:42.000Z",
      counterpart: { name: "hivesuite.app", profileUrl: "/@hivesuite.app" },
      amounts: [{ display: "0.002 HIVE", symbol: "HIVE", sign: "in" }],
      memo: { kind: "text", text: "<b>hi</b>" },
    });
  });

  it("shows a transfer out with an encrypted memo as encrypted", () => {
    const entry = toHistoryEntry(
      row(2, { to: "bob", from: "gtg", memo: "#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c", amount: HBD("53750") }),
      context,
    );
    expect(entry).toMatchObject({ kind: "transfer-out", counterpart: { name: "bob" }, amounts: [{ display: "53.750 HBD", sign: "out" }], memo: { kind: "encrypted" } });
  });

  it("tells power ups to self, sent and received apart", () => {
    expect(toHistoryEntry(row(3, { from: "gtg", to: "gtg", amount: HIVE("1000") }), context)).toMatchObject({ kind: "power-up", counterpart: null });
    expect(toHistoryEntry(row(3, { from: "gtg", to: "guest4test", amount: HIVE("100") }), context)).toMatchObject({
      kind: "power-up-sent",
      counterpart: { name: "guest4test" },
      amounts: [{ display: "0.100 HIVE", sign: "out" }],
    });
    expect(toHistoryEntry(row(3, { from: "gandalf", to: "gtg", amount: HIVE("1234") }), context)).toMatchObject({ kind: "power-up-received" });
  });

  it("shows VESTS as HP at the given share price", () => {
    const entry = toHistoryEntry(row(4, { account: "gtg", vesting_shares: VESTS("26000000000") }), context);
    expect(entry).toMatchObject({ kind: "power-down-start", amounts: [{ display: "13.000 HP", symbol: "HP" }] });
    expect(toHistoryEntry(row(4, { account: "gtg", vesting_shares: VESTS("0") }), context)).toMatchObject({ kind: "power-down-cancel", amounts: [] });
  });

  it("shows power-down payments, own and routed", () => {
    const own = { from_account: "gtg", to_account: "gtg", withdrawn: VESTS("17172828"), deposited: HIVE("8") };
    expect(toHistoryEntry(row(56, own), context)).toMatchObject({ kind: "power-down-payment", counterpart: null, amounts: [{ display: "0.008 HIVE", sign: "in" }] });
    const routedIn = { ...own, from_account: "thefault" };
    expect(toHistoryEntry(row(56, routedIn), context)).toMatchObject({ kind: "power-down-received", counterpart: { name: "thefault" } });
  });

  it("shows delegations from both sides, and removals", () => {
    expect(toHistoryEntry(row(40, { delegatee: "gtg", delegator: "tobywalter", vesting_shares: VESTS("2000000000") }), context)).toMatchObject({
      kind: "delegation-received",
      counterpart: { name: "tobywalter" },
      amounts: [{ display: "1.000 HP", sign: "none" }],
    });
    expect(toHistoryEntry(row(40, { delegatee: "gtg", delegator: "twicejoy", vesting_shares: VESTS("0") }), context)).toMatchObject({
      kind: "delegation-ended",
      amounts: [],
    });
    expect(toHistoryEntry(row(40, { delegatee: "bob", delegator: "gtg", vesting_shares: VESTS("0") }), context)).toMatchObject({ kind: "delegate-remove" });
    expect(toHistoryEntry(row(62, { account: "gtg", vesting_shares: VESTS("4000000000") }), context)).toMatchObject({
      kind: "delegation-returned",
      amounts: [{ display: "2.000 HP", sign: "in" }],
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
      amounts: [{ display: "0.001 HBD", sign: "in" }],
    });
    expect(toHistoryEntry(row(55, { owner: "gtg", interest: HBD("25"), is_saved_into_hbd_balance: false }), context)).toMatchObject({
      kind: "interest",
      amounts: [{ display: "0.025 HBD", sign: "in" }],
    });
  });

  it("shows rewards with only their non-zero parts, linked to the post", () => {
    const claim = { account: "gtg", reward_hbd: HBD("0"), reward_hive: HIVE("0"), reward_vests: VESTS("2000000000") };
    expect(toHistoryEntry(row(39, claim), context)).toMatchObject({ kind: "claim", amounts: [{ display: "1.000 HP", sign: "in" }] });
    const author = { author: "gtg", permlink: "re-x", hbd_payout: HBD("0"), hive_payout: HIVE("335"), vesting_payout: VESTS("4000000000") };
    expect(toHistoryEntry(row(51, author), context)).toMatchObject({
      kind: "author-reward",
      amounts: [{ display: "0.335 HIVE" }, { display: "2.000 HP" }],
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

import { parseAsset } from "@/domain/asset/asset";
import type { HistoryPage, WalletBalances } from "@/domain/wallet/wallet";
import { outgoingSchema, toWalletBalances, walletAccountSchema } from "@/domain/wallet/wallet.data";
import { toHistoryEntry } from "@/domain/wallet/wallet-history";

/**
 * A sample wallet for /dev/ui, built by the real mapper from chain-shaped data (made up, for an
 * account with a bit of everything: a power down, savings on the way, rewards to claim, delegations
 * both ways and one coming back), so the cards show what the page would.
 */
const NOW = new Date("2026-12-19T12:00:00.000Z");
const RATIO = { fundUnits: "221666341169", sharesUnits: "354170050744776973" };

export function sampleWallet(account: string): WalletBalances {
  const row = walletAccountSchema.parse({
    name: account,
    balance: "1250.481 HIVE",
    hbd_balance: "84.120 HBD",
    savings_balance: "300.000 HIVE",
    savings_hbd_balance: "1520.004 HBD",
    reward_hive_balance: "0.000 HIVE",
    reward_hbd_balance: "1.204 HBD",
    reward_vesting_balance: "5811.402215 VESTS",
    vesting_shares: "9500000.000000 VESTS",
    delegated_vesting_shares: "1600000.000000 VESTS",
    received_vesting_shares: "320000.000000 VESTS",
    vesting_withdraw_rate: "153846.153846 VESTS",
    next_vesting_withdrawal: "2026-12-24T08:30:00",
    to_withdraw: 2000000000000,
    withdrawn: 461538461538,
    savings_withdraw_requests: 1,
    voting_manabar: { current_mana: 6400000000000, last_update_time: 1797681600 },
    downvote_manabar: { current_mana: 2050000000000, last_update_time: 1797681600 },
  });
  return toWalletBalances(
    {
      row,
      readAt: NOW.toISOString(),
      withdrawals: [{ to: account, memo: "", request_id: 1797681600, amount: parseAsset("200.000 HBD"), complete: "2026-12-21T09:00:00" }],
      outgoing: outgoingSchema.parse([
        { delegatee: "hivebuzz", vesting_shares: "1000000.000000 VESTS", min_delegation_time: "2026-03-02T10:00:00" },
        { delegatee: "ecency", vesting_shares: "600000.000000 VESTS", min_delegation_time: "2025-11-20T10:00:00" },
      ]),
      expiring: [{ vesting_shares: parseAsset("250000.000000 VESTS"), expiration: "2026-12-22T16:00:00" }],
      rc: { maxRc: 25_000_000_000_000, currentMana: 21_000_000_000_000, lastUpdate: 1797681600 },
    },
    { ratio: RATIO, hbdInterestRate: 800, price: { baseUnits: "250000", quoteUnits: "1000000" } },
    [{ delegator: "bgrana75", vests: "320000.000000", timestamp: new Date("2026-08-01T12:00:00Z") }],
    NOW,
  );
}

const asset = (amount: string, nai: string, precision: number) => ({ nai, amount, precision });
const HIVE = (amount: string) => asset(amount, "@@000000021", 3);
const HBD = (amount: string) => asset(amount, "@@000000013", 3);
const VESTS = (amount: string) => asset(amount, "@@000000037", 6);

/** A first history page through the real history mapper: one of each common kind. */
export function sampleHistory(account: string): HistoryPage {
  const context = { account, ratio: RATIO, locale: "en" };
  const rows = [
    { opTypeId: 2, at: "2026-12-19T11:40:00Z", body: { from: "alice", to: account, amount: HBD("5000"), memo: "For the photos <3" } },
    { opTypeId: 52, at: "2026-12-19T09:12:00Z", body: { curator: account, author: "alice", permlink: "almost-winter", reward: VESTS("1840221") } },
    { opTypeId: 2, at: "2026-12-18T20:05:00Z", body: { from: account, to: "blocktrades", amount: HIVE("100000"), memo: "#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c" } },
    { opTypeId: 56, at: "2026-12-17T08:30:00Z", body: { from_account: account, to_account: account, withdrawn: VESTS("153846153846"), deposited: HIVE("96278") } },
    { opTypeId: 40, at: "2026-12-15T14:00:00Z", body: { delegator: account, delegatee: "hivebuzz", vesting_shares: VESTS("1000000000000") } },
    { opTypeId: 33, at: "2026-12-18T09:00:00Z", body: { from: account, to: account, amount: HBD("200000"), memo: "", request_id: 1797681600 } },
    { opTypeId: 55, at: "2026-12-14T00:00:00Z", body: { owner: account, interest: HBD("9874") } },
  ];
  return {
    entries: rows.flatMap((row, index) => {
      const entry = toHistoryEntry({ seq: String(100 - index), opTypeId: row.opTypeId, at: new Date(row.at), body: row.body }, context);
      return entry ? [entry] : [];
    }),
    cursor: null,
    asOf: NOW.toISOString(),
  };
}

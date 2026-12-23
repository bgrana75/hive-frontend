import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));

import { formatAmount, type Amount } from "./wallet";
import { outgoingSchema, toWalletBalances, walletAccountSchema, type AccountFacts, type ChainFacts } from "./wallet.data";

/**
 * The account row of @theycallmedan from condenser_api.get_accounts (api.hive.blog, 2026-12-22),
 * with the chain's share price and price feed of the same minute. Expected values were computed
 * independently (Python integer maths over the same JSON), not by this code.
 */
const ROW = walletAccountSchema.parse({
  name: "theycallmedan",
  balance: "0.810 HIVE",
  hbd_balance: "0.085 HBD",
  savings_balance: "0.000 HIVE",
  savings_hbd_balance: "0.010 HBD",
  reward_hive_balance: "0.000 HIVE",
  reward_hbd_balance: "0.000 HBD",
  reward_vesting_balance: "11509.913684 VESTS",
  vesting_shares: "1482928656.926156 VESTS",
  delegated_vesting_shares: "1029580395.613865 VESTS",
  received_vesting_shares: "57215.708689 VESTS",
  vesting_withdraw_rate: "63761527.960831 VESTS",
  next_vesting_withdrawal: "2026-12-25T01:23:15",
  to_withdraw: 828899863490797,
  withdrawn: 382569167764986,
  savings_withdraw_requests: 0,
  voting_manabar: { current_mana: 190434290909709, last_update_time: 1797994110 },
  downvote_manabar: { current_mana: 97410987265037, last_update_time: 1797994110 },
});

const CHAIN: ChainFacts = {
  ratio: { fundUnits: "221666341169", sharesUnits: "354170050744776973" },
  hbdInterestRate: 800,
  price: { baseUnits: "587291745040", quoteUnits: "18334948199250" },
};

const FACTS: AccountFacts = {
  row: ROW,
  readAt: "2026-12-22T12:00:00.000Z",
  withdrawals: [],
  outgoing: outgoingSchema.parse([
    { delegatee: "enrique89", vesting_shares: "34649901.557878 VESTS", min_delegation_time: "2024-03-26T20:17:54" },
    { delegatee: "meno", vesting_shares: "122756649.743334 VESTS", min_delegation_time: "2026-02-20T18:37:03" },
  ]),
  expiring: [],
  rc: null,
};

const NOW = new Date("2026-12-22T12:00:00Z");

/** An amount as the English UI writes it. */
const shown = (amount: Amount) => formatAmount(amount, "en");

describe("toWalletBalances", () => {
  const wallet = toWalletBalances(FACTS, CHAIN, [{ delegator: "alice", vests: "1626.488851", timestamp: null }], NOW);

  it("shows liquid and savings balances exactly", () => {
    expect([shown(wallet.hive), shown(wallet.hbd), shown(wallet.savings.hive), shown(wallet.savings.hbd)]).toEqual(["0.810", "0.085", "0.000", "0.010"]);
    expect(wallet.savings.hbdInterestPercent).toBe(8);
  });

  it("converts VESTS to HP with the share price, floored to 3 decimals", () => {
    expect(shown(wallet.hivePower.own)).toBe("928,128.645");
    expect(shown(wallet.hivePower.delegatedOut)).toBe("644,389.097");
    expect(shown(wallet.hivePower.received)).toBe("35.809");
    // own − delegated + received − the next power-down instalment
    expect(shown(wallet.hivePower.effective)).toBe("243,868.583");
  });

  it("limits delegation and power down to what is free", () => {
    expect(wallet.hivePower.delegatableVests).toBe("7017565586480");
    expect(wallet.hivePower.powerDownableVests).toBe("453348261312291");
  });

  it("reads a running power down: weekly amount, next date, what is left", () => {
    expect(wallet.powerDown).toEqual({
      weeklyHp: { units: "39906775", symbol: "HP" },
      nextAt: "2026-12-25T01:23:15.000Z",
      remainingHp: { units: "279347426", symbol: "HP" },
      remainingWeeks: 7,
    });
  });

  it("lists unclaimed rewards and the exact claim texts", () => {
    expect(wallet.rewards.pending).toBe(true);
    expect(shown(wallet.rewards.hp)).toBe("7.203");
    expect(wallet.rewards.claim).toEqual({ rewardHive: "0.000 HIVE", rewardHbd: "0.000 HBD", rewardVests: "11509.913684 VESTS" });
  });

  it("orders outgoing delegations largest first and maps incoming ones", () => {
    expect(wallet.delegations.outgoing.map((entry) => [entry.account.name, shown(entry.hp)])).toEqual([
      ["meno", "76,830.373"],
      ["enrique89", "21,686.522"],
    ]);
    expect(wallet.delegations.incoming?.[0]).toMatchObject({ vests: "1626488851", since: null });
  });

  it("estimates the value from the internal price feed", () => {
    // (0.810 + 0 + 928,128.645 HIVE) × feed + 0.085 + 0.010 HBD = 29,729.263 HBD
    expect(wallet.estimatedValueMilliHbd).toBe("29729263");
    expect(wallet.feedPrice).toEqual({ units: "32", symbol: "HBD" });
  });

  it("has no power down when the chain says none, and no value without a feed", () => {
    const idle = toWalletBalances(
      { ...FACTS, row: { ...ROW, next_vesting_withdrawal: "1969-12-31T23:59:59", vesting_withdraw_rate: { ...ROW.vesting_withdraw_rate, units: "0" } } },
      { ...CHAIN, price: null },
      null,
      NOW,
    );
    expect(idle.powerDown).toBeNull();
    expect(idle.estimatedValueMilliHbd).toBeNull();
    expect(idle.delegations.incoming).toBeNull();
    expect(idle.hivePower.delegatableVests).toBe("453348261312291");
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));

const { accountsSchema, toVotingAccount } = await import("./vote.data");

/** A condenser_api.get_accounts row (fields trimmed to what the vote maths reads; shape of a real row). */
const row = {
  name: "alice",
  vesting_shares: "1000000.000000 VESTS",
  delegated_vesting_shares: "200000.000000 VESTS",
  received_vesting_shares: { amount: "50000000000", precision: 6, nai: "@@000000037" },
  vesting_withdraw_rate: "0.000000 VESTS",
  to_withdraw: 0,
  withdrawn: "0",
  next_vesting_withdrawal: "1969-12-31T23:59:59",
  voting_manabar: { current_mana: "850000000000", last_update_time: 1766400000 },
  downvote_manabar: { current_mana: 212500000000, last_update_time: 1766400000 },
};

describe("toVotingAccount", () => {
  it("reads both asset formats and big numbers as strings or numbers, in VESTS satoshis", () => {
    const [parsed] = accountsSchema.parse([row]);
    expect(toVotingAccount(parsed)).toEqual({
      vestingShares: 1e12,
      delegatedVestingShares: 2e11,
      receivedVestingShares: 5e10,
      vestingWithdrawRate: 0,
      toWithdraw: 0,
      withdrawn: 0,
      poweringDown: false,
      votingManabar: { currentMana: 850_000_000_000, lastUpdate: 1766400000 },
      downvoteManabar: { currentMana: 212_500_000_000, lastUpdate: 1766400000 },
    });
    expect(toVotingAccount({ ...parsed, next_vesting_withdrawal: "2026-12-29T10:00:00" }).poweringDown).toBe(true);
  });
});

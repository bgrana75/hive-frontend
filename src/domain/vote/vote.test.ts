import { describe, expect, it } from "vitest";

import {
  DEFAULT_VOTE_PREFERENCES,
  directionOf,
  effectiveVests,
  estimateVoteMilliHbd,
  hbdPerRshare,
  MANA_REGENERATION_SECONDS,
  manaFill,
  manaLevelAt,
  manaPercent,
  percentToWeight,
  regeneratedMana,
  rsharesToMilliHbd,
  timeToFullParts,
  viewerManaOf,
  VOTE_DUST_THRESHOLD,
  voteInputSchema,
  voteOperation,
  votePowerOf,
  votePreferencesSchema,
  voteRshares,
  type RewardFacts,
  type VotingAccount,
} from "./vote";

/**
 * Fixture: an account with 1,000,000 VESTS (1e12 satoshis), no delegations, full mana, and the
 * reward facts of a typical day (recent_claims 6e17, reward balance 800,000 HIVE, 0.25 HBD/HIVE).
 * The skill's check (§5, verified against peakd): a full vote at full mana casts
 * effectiveVests × 1e6 × 0.02 rshares, minus the dust threshold here.
 */
const NOW = new Date("2026-12-22T12:00:00Z");
const NOW_S = NOW.getTime() / 1000;
const VESTS = 1_000_000 * 1e6;

const account = (extra: Partial<VotingAccount> = {}): VotingAccount => ({
  vestingShares: VESTS,
  delegatedVestingShares: 0,
  receivedVestingShares: 0,
  vestingWithdrawRate: 0,
  toWithdraw: 0,
  withdrawn: 0,
  poweringDown: false,
  votingManabar: { currentMana: VESTS, lastUpdate: NOW_S },
  downvoteManabar: { currentMana: VESTS / 4, lastUpdate: NOW_S },
  ...extra,
});
const rewards: RewardFacts = { recentClaims: 6e17, rewardBalanceHive: 800_000, hbdPerHive: 0.25, votePowerReserveRate: 10 };

describe("the vote operation", () => {
  it("builds the exact chain operation", () => {
    expect(JSON.stringify(voteOperation("alice", { author: "bob", permlink: "my-post", weight: -2500 }))).toBe(
      '["vote",{"voter":"alice","author":"bob","permlink":"my-post","weight":-2500}]',
    );
  });

  it("accepts weights from -100 % to 100 % in whole basis points, valid names only", () => {
    expect(voteInputSchema.safeParse({ author: "bob", permlink: "p", weight: 0 }).success).toBe(true);
    expect(voteInputSchema.safeParse({ author: "bob", permlink: "p", weight: 10_000 }).success).toBe(true);
    for (const bad of [{ weight: 10_001 }, { weight: -10_001 }, { weight: 50.5 }, { author: "Bob" }, { permlink: "has space" }]) {
      expect(voteInputSchema.safeParse({ author: "bob", permlink: "p", weight: 100, ...bad }).success).toBe(false);
    }
  });

  it("turns slider percents into signed chain weights and back into a direction", () => {
    expect(percentToWeight(100, "up")).toBe(10_000);
    expect(percentToWeight(25, "down")).toBe(-2_500);
    expect(percentToWeight(0, "up")).toBe(100); // at least 1 %
    expect(percentToWeight(150, "up")).toBe(10_000);
    expect(directionOf(1)).toBe("up");
    expect(directionOf(-1)).toBe("down");
    expect(directionOf(0)).toBeNull();
    expect(directionOf(null)).toBeNull();
  });

  it("remembers starting weights per direction, 1–100 %, 100 % by default", () => {
    expect(DEFAULT_VOTE_PREFERENCES).toEqual({ upPercent: 100, downPercent: 100 });
    expect(votePreferencesSchema.safeParse({ upPercent: 50, downPercent: 1 }).success).toBe(true);
    expect(votePreferencesSchema.safeParse({ upPercent: 0, downPercent: 100 }).success).toBe(false);
    expect(votePreferencesSchema.safeParse({ upPercent: 50, downPercent: 101 }).success).toBe(false);
  });
});

describe("mana", () => {
  it("regenerates linearly over 5 days and stops at the maximum", () => {
    const bar = { currentMana: 0, lastUpdate: NOW_S };
    expect(regeneratedMana(bar, 1000, NOW_S + 432_000 / 2)).toBe(500);
    expect(regeneratedMana(bar, 1000, NOW_S + 432_000 * 2)).toBe(1000);
    expect(regeneratedMana(bar, 1000, NOW_S - 100)).toBe(0); // clock skew never goes negative
    expect(regeneratedMana(bar, 0, NOW_S + 1000)).toBe(0);
  });

  it("counts delegations both ways and the next power-down instalment", () => {
    expect(effectiveVests(account({ delegatedVestingShares: 200e6, receivedVestingShares: 50e6 }))).toBe(VESTS - 150e6);
    expect(effectiveVests(account({ poweringDown: true, vestingWithdrawRate: 10e6, toWithdraw: 130e6, withdrawn: 125e6 }))).toBe(VESTS - 5e6);
    expect(effectiveVests(account({ poweringDown: false, vestingWithdrawRate: 10e6, toWithdraw: 130e6 }))).toBe(VESTS);
    expect(effectiveVests(account({ delegatedVestingShares: VESTS * 2 }))).toBe(0);
  });

  it("builds the VotePower DTO: mana now, a downvote pool of a quarter, RC percent", () => {
    const power = votePowerOf(
      account({ votingManabar: { currentMana: VESTS / 2, lastUpdate: NOW_S - 43_200 } }),
      rewards,
      { maxRc: 1000, manabar: { currentMana: 250, lastUpdate: NOW_S } },
      NOW,
    );
    expect(power.upMax).toBe(VESTS);
    expect(power.upMana).toBe(VESTS / 2 + VESTS / 10); // half, plus 12 h of regeneration (10 %)
    expect(power.downMax).toBe(VESTS / 4);
    expect(power.rcPercent).toBe(25);
    expect(power.reserveRate).toBe(10);
    expect(power.asOf).toBe(NOW.toISOString());
    expect(manaPercent(power.upMana, power.upMax)).toBe(60);
    expect(votePowerOf(account(), rewards, null, NOW).rcPercent).toBeNull();
  });
});

describe("vote value", () => {
  const power = votePowerOf(account(), rewards, null, NOW);

  it("a full vote at full mana spends 2 % of the mana, minus the dust threshold (skill §5)", () => {
    expect(voteRshares(power, 10_000)).toBe(VESTS * 0.02 - VOTE_DUST_THRESHOLD);
    expect(voteRshares(power, 5_000)).toBe(VESTS * 0.01 - VOTE_DUST_THRESHOLD);
    expect(voteRshares(power, 0)).toBe(0);
  });

  it("a full downvote with a full pool is worth a full upvote, negative", () => {
    expect(voteRshares(power, -10_000)).toBe(-(VESTS * 0.02 - VOTE_DUST_THRESHOLD));
  });

  it("a downvote with an empty pool falls back to the voting mana", () => {
    const empty = { ...power, downMana: 0 };
    expect(voteRshares(empty, -10_000)).toBe(-(VESTS * 0.02 - VOTE_DUST_THRESHOLD));
    const tired = { ...power, downMana: 0, upMana: VESTS / 2 };
    expect(voteRshares(tired, -10_000)).toBe(-(VESTS * 0.01 - VOTE_DUST_THRESHOLD));
  });

  it("a dust vote casts nothing", () => {
    expect(voteRshares({ ...power, upMana: 1e9 }, 100)).toBe(0);
  });

  it("prices rshares in milli-HBD through the reward fund and the feed", () => {
    expect(hbdPerRshare(rewards)).toBeCloseTo((800_000 / 6e17) * 0.25, 25);
    expect(hbdPerRshare({ ...rewards, recentClaims: 0 })).toBe(0);
    // 2e10 - 5e7 rshares × 3.333e-13 HBD = 0.00665 HBD = 7 milli-HBD (rounded)
    expect(estimateVoteMilliHbd(power, 10_000)).toBe(rsharesToMilliHbd(VESTS * 0.02 - VOTE_DUST_THRESHOLD, power.hbdPerRshare));
    expect(estimateVoteMilliHbd(power, 10_000)).toBe(7);
    // A 100× larger account (100M VESTS) gets ~0.67 HBD.
    const whale = votePowerOf(account({ vestingShares: VESTS * 100, votingManabar: { currentMana: VESTS * 100, lastUpdate: NOW_S } }), rewards, null, NOW);
    expect(estimateVoteMilliHbd(whale, 10_000)).toBe(667);
    expect(estimateVoteMilliHbd(whale, -10_000)).toBe(-667);
  });
});

describe("the viewer's resource bars", () => {
  const DAY = 86_400;
  const source = (currentMana: number, lastUpdate: number, max = 1_000) => ({ currentMana, lastUpdate, max });

  it("regenerates linearly over 5 days from the stored mana: 20 % a day", () => {
    expect(manaLevelAt(source(500, NOW_S), NOW_S, MANA_REGENERATION_SECONDS)).toEqual({ percent: 50, secondsToFull: 2.5 * DAY });
    const dayLater = manaLevelAt(source(500, NOW_S - DAY), NOW_S, MANA_REGENERATION_SECONDS);
    expect(dayLater?.percent).toBe(70);
    expect(dayLater?.secondsToFull).toBeCloseTo(1.5 * DAY, 3);
  });

  it("caps at 100 %, also when the stored mana is above the maximum (a delegation removed)", () => {
    expect(manaLevelAt(source(900, NOW_S - 3 * DAY), NOW_S, MANA_REGENERATION_SECONDS)).toEqual({ percent: 100, secondsToFull: 0 });
    expect(manaLevelAt(source(1_500, NOW_S), NOW_S, MANA_REGENERATION_SECONDS)).toEqual({ percent: 100, secondsToFull: 0 });
  });

  it("gives no value without a maximum (no stake, no RC)", () => {
    expect(manaLevelAt(source(0, NOW_S, 0), NOW_S, MANA_REGENERATION_SECONDS)).toBeNull();
    expect(manaFill(5, 0, MANA_REGENERATION_SECONDS)).toBeNull();
    expect(manaFill(5, Number.NaN, MANA_REGENERATION_SECONDS)).toBeNull();
  });

  it("counts a last update in the future (clock skew) as now, never as more or less mana", () => {
    expect(manaLevelAt(source(400, NOW_S + 600), NOW_S, MANA_REGENERATION_SECONDS)).toEqual({ percent: 40, secondsToFull: 3 * DAY });
  });

  it("keeps two decimals, rounded down, so 100.00 means full", () => {
    expect(manaFill(874_299, 1_000_000, MANA_REGENERATION_SECONDS)?.percent).toBe(87.42);
    expect(manaFill(999_999, 1_000_000, MANA_REGENERATION_SECONDS)?.percent).toBe(99.99);
    expect(manaFill(-5, 1_000, MANA_REGENERATION_SECONDS)?.percent).toBe(0);
  });

  it("builds the DTO from the vote estimate's facts: the voting maximum is the effective VESTS; a zero maximum is no bar", () => {
    const bar = { currentMana: VESTS / 2, lastUpdate: NOW_S };
    const delegating = account({ delegatedVestingShares: VESTS / 4, votingManabar: bar });
    expect(viewerManaOf(delegating, { maxRc: 5e9, manabar: { currentMana: 1e9, lastUpdate: NOW_S } })).toEqual({
      voting: { ...bar, max: (VESTS * 3) / 4 },
      rc: { currentMana: 1e9, lastUpdate: NOW_S, max: 5e9 },
    });
    expect(viewerManaOf(account({ vestingShares: 0 }), { maxRc: 0, manabar: bar })).toEqual({ voting: null, rc: null });
    expect(viewerManaOf(delegating, null).rc).toBeNull();
  });

  it("time to full in days and hours, rounded up to the hour; null when full", () => {
    expect(timeToFullParts(28 * 3600)).toEqual({ days: 1, hours: 4 });
    expect(timeToFullParts(3 * 3600 + 1)).toEqual({ days: 0, hours: 4 });
    expect(timeToFullParts(24 * 3600)).toEqual({ days: 1, hours: 0 });
    expect(timeToFullParts(0)).toBeNull();
  });
});

import { z } from "zod";

import { contentTargetSchema } from "@/domain/content/content";
import { decodeAccountKeyCursor, encodeAccountKeyCursor, ISO_TIME_KEY, type UserRef } from "@/domain/user/user";
import type { VoteOperation } from "@/lib/hive-operations";

/**
 * The Hive vote (stake-weighted, financial; docs/UI_DESIGN.md: a badge of its own, apart from the
 * heart): the operation, and the ONE home of the vote maths (CLAUDE.md §4 "vote value"): voting
 * mana, downvote mana, Resource Credits and the estimated value of a vote. Pure; runs on the
 * server (the DAL turns chain data into a VotePower) and in the browser (estimates while the user
 * moves the weight slider). The formulas follow hived's vote evaluator and the hafsql-hive skill
 * §4–§6; money maths is tested with fixtures (vote.test.ts).
 *
 * Votes are never an interest signal and never rank anything (CLAUDE.md §6): nothing here is
 * stored as a signal.
 */

/** 100 % in the chain's basis points (HIVE_100_PERCENT). */
export const FULL_WEIGHT = 10_000;
/** Voting and downvote mana regenerate fully in 5 days (HIVE_VOTING_MANA_REGENERATION_SECONDS). */
export const MANA_REGENERATION_SECONDS = 5 * 24 * 60 * 60;
/** Resource Credits also regenerate fully in 5 days (rc plugin). */
export const RC_REGENERATION_SECONDS = 5 * 24 * 60 * 60;
/** The downvote pool is this share of the voting mana (HIVE_DOWNVOTE_POOL_PERCENT_HF21, basis points). */
export const DOWNVOTE_POOL_PERCENT = 2_500;
/** rshares the chain subtracts from every vote (HIVE_VOTE_DUST_THRESHOLD). */
export const VOTE_DUST_THRESHOLD = 50_000_000;
/** The chain's current `vote_power_reserve_rate` (read from the chain when available; this is the fallback). */
export const DEFAULT_VOTE_POWER_RESERVE_RATE = 10;
/** Upvotes cannot raise a payout in its last 12 hours (HIVE_UPVOTE_LOCKOUT_SECONDS). */
export const UPVOTE_LOCKOUT_HOURS = 12;
/** One vote every 3 seconds per account (HIVE_MIN_VOTE_INTERVAL_SEC); the browser spaces votes this far apart. */
export const MIN_VOTE_INTERVAL_MS = 3_000;
/** The weight the vote weight control starts at until the user picks another (Settings), in percent. */
export const DEFAULT_VOTE_PERCENT = 100;

// ---------------------------------------------------------------------------------------------
// The operation

/** A vote from outside (an action input): the target and the weight in basis points; 0 removes the vote. */
export const voteInputSchema = contentTargetSchema.extend({
  weight: z.number().int().min(-FULL_WEIGHT).max(FULL_WEIGHT),
});
export type VoteInput = z.infer<typeof voteInputSchema>;

/**
 * The `vote` operation. The one builder: the wallet path and the server signer both use it
 * (through the signing registry, src/domain/signing/signing.ts), so both send the same operation.
 */
export function voteOperation(voter: string, { author, permlink, weight }: VoteInput): VoteOperation {
  return ["vote", { voter, author, permlink, weight }];
}

/** A percentage (1–100, as the slider and the setting hold it) as chain weight, signed by direction. */
export function percentToWeight(percent: number, direction: "up" | "down"): number {
  const clamped = Math.min(100, Math.max(1, Math.round(percent)));
  return (direction === "up" ? 1 : -1) * clamped * (FULL_WEIGHT / 100);
}

/** The direction of a chain weight; null for no vote. */
export function directionOf(weight: number | null): "up" | "down" | null {
  if (weight === null || weight === 0) return null;
  return weight > 0 ? "up" : "down";
}

// ---------------------------------------------------------------------------------------------
// The maths (hived vote_evaluator; hafsql-hive skill §4–§6)

/** A manabar as the chain stores it: mana at `lastUpdate` (seconds since the epoch). */
export interface Manabar {
  currentMana: number;
  lastUpdate: number;
}

/**
 * Mana now: the stored value regenerated linearly since its last update, capped at `max`
 * (hived `manabar::regenerate_mana`). Numbers are doubles: VESTS satoshis reach 1e18, so the
 * result is an estimate to ~15 significant digits, plenty for a percentage or a dollar value.
 */
export function regeneratedMana(bar: Manabar, max: number, nowSeconds: number, regenerationSeconds = MANA_REGENERATION_SECONDS): number {
  if (max <= 0) return 0;
  const elapsed = Math.max(0, nowSeconds - bar.lastUpdate);
  return Math.min(max, bar.currentMana + (elapsed * max) / regenerationSeconds);
}

/** The account facts the vote maths needs, in VESTS satoshis (whole VESTS × 1e6). */
export interface VotingAccount {
  vestingShares: number;
  delegatedVestingShares: number;
  receivedVestingShares: number;
  /** Power-down: VESTS per week still to come (0 when not powering down). */
  vestingWithdrawRate: number;
  /** Total of the power-down and how much of it is done. */
  toWithdraw: number;
  withdrawn: number;
  /** Whether a power-down is in progress (`next_vesting_withdrawal` is set). */
  poweringDown: boolean;
  votingManabar: Manabar;
  downvoteManabar: Manabar;
}

/**
 * The voting mana's maximum: own VESTS minus delegated out plus delegated in, minus the next
 * power-down instalment (hived `get_effective_vesting_shares`).
 */
export function effectiveVests(account: VotingAccount): number {
  const base = account.vestingShares - account.delegatedVestingShares + account.receivedVestingShares;
  const pending = account.poweringDown ? Math.min(account.vestingWithdrawRate, account.toWithdraw - account.withdrawn) : 0;
  return Math.max(0, base - Math.max(0, pending));
}

/** Global facts: the reward fund and the price feed. */
export interface RewardFacts {
  /** `recent_claims` of the post reward fund. */
  recentClaims: number;
  /** `reward_balance` of the post reward fund, in HIVE. */
  rewardBalanceHive: number;
  /** The median price feed, HBD per HIVE. */
  hbdPerHive: number;
  /** `vote_power_reserve_rate` from the dynamic global properties. */
  votePowerReserveRate: number;
}

/** HBD that one rshare adds to a payout right now (the vote's share of the reward pool, priced). */
export function hbdPerRshare({ recentClaims, rewardBalanceHive, hbdPerHive }: RewardFacts): number {
  return recentClaims > 0 ? (rewardBalanceHive / recentClaims) * hbdPerHive : 0;
}

/** The voting state the browser needs to estimate a vote, computed once by the DAL. Plain and serialisable. */
export interface VotePower {
  /** Voting mana now and at most, VESTS satoshis. */
  upMana: number;
  upMax: number;
  /** Downvote mana now and at most (a quarter of the voting mana's maximum). */
  downMana: number;
  downMax: number;
  /** Resource Credits left, percent with one decimal; null when the chain did not say. */
  rcPercent: number | null;
  /** `vote_power_reserve_rate`. */
  reserveRate: number;
  /** `hbdPerRshare` at the time of reading. */
  hbdPerRshare: number;
  /** ISO time the numbers were read at. */
  asOf: string;
}

/** Builds the VotePower DTO from chain facts. The ONE place these numbers are put together. */
export function votePowerOf(
  account: VotingAccount,
  rewards: RewardFacts,
  rc: { maxRc: number; manabar: Manabar } | null,
  now: Date,
): VotePower {
  const nowSeconds = now.getTime() / 1000;
  const upMax = effectiveVests(account);
  const downMax = (upMax * DOWNVOTE_POOL_PERCENT) / FULL_WEIGHT;
  const rcNow = rc ? regeneratedMana(rc.manabar, rc.maxRc, nowSeconds, RC_REGENERATION_SECONDS) : null;
  return {
    upMana: regeneratedMana(account.votingManabar, upMax, nowSeconds),
    upMax,
    downMana: regeneratedMana(account.downvoteManabar, downMax, nowSeconds),
    downMax,
    rcPercent: rc && rc.maxRc > 0 && rcNow !== null ? Math.round((rcNow / rc.maxRc) * 1000) / 10 : null,
    reserveRate: rewards.votePowerReserveRate,
    hbdPerRshare: hbdPerRshare(rewards),
    asOf: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------
// The viewer's resource bars (voting power and Resource Credits under the header's avatar)

/** A manabar with its maximum: what the browser needs to compute the level at any moment, so it ticks up without a read. */
export interface ManaSource extends Manabar {
  max: number;
}

/** The viewer's two bars as the chain stores them; each null when the chain did not say (or the maximum is 0). */
export interface ViewerMana {
  voting: ManaSource | null;
  rc: ManaSource | null;
}

/** A bar's level: percent with two decimals (rounded down, so 100.00 means full) and the seconds until full. */
export interface ManaLevel {
  percent: number;
  secondsToFull: number;
}

/** Below this percent a bar shows as low. */
export const LOW_MANA_PERCENT = 20;

/** The level of `current` out of `max`; null when there is no maximum (no stake, no RC). Mana above the maximum counts as full. */
export function manaFill(current: number, max: number, regenerationSeconds: number): ManaLevel | null {
  if (!(max > 0)) return null;
  const share = Math.min(1, Math.max(0, current / max));
  return { percent: Math.floor(share * 10_000) / 100, secondsToFull: (1 - share) * regenerationSeconds };
}

/**
 * A bar's level at `nowSeconds`: the stored mana regenerated linearly since its update (a last
 * update in the future, from clock skew, counts as now), capped at full. Null without a maximum.
 */
export function manaLevelAt(source: ManaSource, nowSeconds: number, regenerationSeconds: number): ManaLevel | null {
  return manaFill(regeneratedMana(source, source.max, nowSeconds, regenerationSeconds), source.max, regenerationSeconds);
}

/** Builds the ViewerMana DTO from the chain facts the vote estimate reads too. The ONE place these bars are put together. */
export function viewerManaOf(account: VotingAccount, rc: { maxRc: number; manabar: Manabar } | null): ViewerMana {
  const upMax = effectiveVests(account);
  return {
    voting: upMax > 0 ? { ...account.votingManabar, max: upMax } : null,
    rc: rc && rc.maxRc > 0 ? { ...rc.manabar, max: rc.maxRc } : null,
  };
}

/** Whole days and hours until full, rounded up to the hour (for "full in 1d 4h"); null when full. */
export function timeToFullParts(secondsToFull: number): { days: number; hours: number } | null {
  const hours = Math.ceil(secondsToFull / 3600);
  return hours > 0 ? { days: Math.floor(hours / 24), hours: hours % 24 } : null;
}

/** Voting mana in percent (one decimal), for display. */
export const manaPercent = (mana: number, max: number) => (max > 0 ? Math.round((mana / max) * 1000) / 10 : 0);

/**
 * The rshares a vote of `weight` would cast now (hived vote_evaluator): the mana it spends is
 * `mana × |weight| / 100 % × 1 day / (reserve rate × 5 days)` (2 % of the mana for a full vote at
 * reserve rate 10), rounded up, minus the dust threshold. A downvote spends the larger of the
 * downvote mana scaled to the full pool and the voting mana, so a full downvote at a full pool is
 * worth as much as a full upvote. Negative for downvotes; 0 for weight 0 or a dust vote.
 */
export function voteRshares(power: Pick<VotePower, "upMana" | "downMana" | "reserveRate">, weight: number): number {
  if (weight === 0) return 0;
  const absWeight = Math.min(FULL_WEIGHT, Math.abs(weight));
  const mana = weight < 0 ? Math.max((power.downMana * FULL_WEIGHT) / DOWNVOTE_POOL_PERCENT, power.upMana) : power.upMana;
  const denominator = power.reserveRate * MANA_REGENERATION_SECONDS;
  const used = Math.ceil(((mana * absWeight * 86_400) / FULL_WEIGHT) / denominator);
  const rshares = Math.max(0, used - VOTE_DUST_THRESHOLD);
  return weight < 0 ? -rshares : rshares;
}

/** HBD of a number of rshares at the given rate, in milli-HBD (the unit payouts use; formatPayout shows it). */
export function rsharesToMilliHbd(rshares: number, rate: number): number {
  return Math.round(rshares * rate * 1000);
}

/** The estimated change of the payout, in milli-HBD, if a vote of `weight` were cast now. */
export function estimateVoteMilliHbd(power: VotePower, weight: number): number {
  return rsharesToMilliHbd(voteRshares(power, weight), power.hbdPerRshare);
}

// ---------------------------------------------------------------------------------------------
// The viewer's vote weights (owner decision 2026-12-23: the weight control is an approved part of
// the badge; the weight is remembered per user, separately for upvotes and downvotes)

/** The weight the vote weight control starts at, per direction, in percent (1–100). Set on /settings and by the weight control. */
export interface VotePreferences {
  upPercent: number;
  downPercent: number;
}

export const DEFAULT_VOTE_PREFERENCES: VotePreferences = { upPercent: DEFAULT_VOTE_PERCENT, downPercent: DEFAULT_VOTE_PERCENT };

const percent = z.number().int().min(1).max(100);
export const votePreferencesSchema = z.object({ upPercent: percent, downPercent: percent });

/** Quick choices in the weight control. */
export const VOTE_PRESETS = [10, 25, 50, 75, 100] as const;

// ---------------------------------------------------------------------------------------------
// Who voted (the voters list behind the payout amount; public chain data, loaded only when opened)

/** Voters per page of the list. */
export const VOTERS_PAGE_SIZE = 20;

/** Biggest vote first (by the size of its rshares, downvotes included), or the newest first. */
export const VOTER_SORTS = ["value", "newest"] as const;
export type VoterSort = (typeof VOTER_SORTS)[number];

/** One vote on an item, as the list shows it. `rshares` is signed (negative: a downvote). */
export interface Voter {
  voter: UserRef;
  /** Chain weight in basis points, signed. */
  weight: number;
  rshares: number;
  /** When it was cast or last changed (ISO). */
  votedAt: string;
}

/** The count and the net rshares of all current votes (removed votes, weight 0, left out). */
export interface VotersSummary {
  total: number;
  netRshares: number;
}

export interface VotersPage {
  voters: Voter[];
  /** The cursor of the next page; null at the end. */
  next: string | null;
}

/**
 * A vote's share of the payout in milli-HBD: its rshares over the item's net rshares, times the
 * payout (pending, or the total paid out). Negative for a downvote; 0 when nothing would be paid.
 * Display only: the chain's payout is computed once at the end of the window.
 */
export function voteShareMilliHbd(rshares: number, netRshares: number, payoutMilliHbd: number): number {
  if (netRshares <= 0 || payoutMilliHbd <= 0 || !Number.isFinite(rshares)) return 0;
  return Math.round((rshares / netRshares) * payoutMilliHbd);
}

const CURSOR_KEY = { value: /^\d{1,20}$/, newest: ISO_TIME_KEY } as const;

/** The keyset cursor after `voter` in `sort` order: "<|rshares| or time>~<account>". */
export function votersCursor(sort: VoterSort, voter: Voter): string {
  const key = sort === "value" ? String(Math.abs(Math.round(voter.rshares))) : new Date(voter.votedAt).toISOString();
  return encodeAccountKeyCursor(key, voter.voter.name);
}

/** A cursor back to its parts; null when it is not one this sort made. */
export function parseVotersCursor(sort: VoterSort, cursor: string): { key: string; voter: string } | null {
  const parts = decodeAccountKeyCursor(cursor, CURSOR_KEY[sort]);
  return parts && { key: parts.key, voter: parts.account };
}

export const votersQuerySchema = contentTargetSchema.extend({
  sort: z.enum(VOTER_SORTS).default("value"),
  cursor: z.string().max(80).nullable().default(null),
});
export type VotersQuery = z.infer<typeof votersQuerySchema>;

/** The list with the viewer's own vote first (pinned), not repeated further down. */
export function pinVoter(voters: readonly Voter[], mine: Voter | null): Voter[] {
  if (!mine) return [...voters];
  return [mine, ...voters.filter(({ voter }) => voter.name !== mine.voter.name)];
}

// ---------------------------------------------------------------------------------------------
// Vote counts next to the arrows: read live for the items on screen (never stored), the same rule
// as the voters list's count (a removed vote, weight 0, is not a vote).

/** Items per counts request: one cache entry, one tag per item (Next.js takes 128 per call). */
export const MAX_VOTE_COUNT_TARGETS = 100;

export const voteCountsRequestSchema = z.object({ targets: z.array(contentTargetSchema).min(1).max(MAX_VOTE_COUNT_TARGETS) });

/** Current votes per item, keyed `contentKey(author, permlink)`; an item HafSQL does not know is absent. */
export type VoteCounts = Record<string, number>;

/**
 * The count shown next to the arrows: the live count plus the viewer's own change on this page (a
 * new vote +1, a removed one −1), never below 0. Unknown (null) while the count has not arrived.
 */
export function shownVoteCount(liveCount: number | null | undefined, viewerDelta: number): number | null {
  return liveCount === null || liveCount === undefined ? null : Math.max(0, liveCount + viewerDelta);
}

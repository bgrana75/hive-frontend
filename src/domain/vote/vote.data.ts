import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

import { assetSchema } from "@/domain/asset/asset";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { getDb } from "@/server/db";
import { hiveRpc } from "@/server/hive-rpc";

import {
  DEFAULT_VOTE_POWER_RESERVE_RATE,
  DEFAULT_VOTE_PREFERENCES,
  votePowerOf,
  votePreferencesSchema,
  type RewardFacts,
  type VotePower,
  type VotePreferences,
  type VotingAccount,
} from "./vote";

/**
 * The votes DAL: the chain facts behind a vote estimate, read from Hive API nodes (HafSQL has no
 * live manabars), turned into a VotePower by the one function in vote.ts. Never one call per card:
 * the browser asks once per page, when the viewer first votes or opens the weight control.
 *
 * - The reward fund, price feed and reserve rate are the same for everyone and move slowly: one
 *   read per 5 minutes for the whole site.
 * - The viewer's account and Resource Credits: cached 30 s per account (a vote changes the mana by
 *   at most 2 %; the badge's estimate needs no more precision than that).
 */

const GLOBAL_CACHE_LIFE = { stale: 60, revalidate: 300, expire: 900 } as const;
const ACCOUNT_CACHE_LIFE = { stale: 15, revalidate: 30, expire: 120 } as const;
const RPC_OPTIONS = { timeoutMs: 6_000 } as const;

/** Big integers arrive as numbers or strings depending on the node. */
const bigNumber = z.union([z.number(), z.string().regex(/^-?\d+$/)]).transform(Number);
const manabarSchema = z.object({ current_mana: bigNumber, last_update_time: z.number() });

/** condenser_api.get_accounts, the fields the vote maths reads. */
export const accountsSchema = z.array(
  z.object({
    name: z.string(),
    vesting_shares: assetSchema,
    delegated_vesting_shares: assetSchema,
    received_vesting_shares: assetSchema,
    vesting_withdraw_rate: assetSchema,
    to_withdraw: bigNumber,
    withdrawn: bigNumber,
    next_vesting_withdrawal: z.string(),
    voting_manabar: manabarSchema,
    downvote_manabar: manabarSchema,
  }),
);
const rewardFundSchema = z.object({ recent_claims: bigNumber, reward_balance: assetSchema });
const priceSchema = z.object({ base: assetSchema, quote: assetSchema });
const globalsSchema = z.object({ vote_power_reserve_rate: z.number().int().positive().optional() });
const rcSchema = z.object({
  rc_accounts: z.array(z.object({ account: z.string(), max_rc: bigNumber, rc_manabar: manabarSchema })),
});

/** VESTS as satoshis (the chain's integer unit), as a double. */
const satoshis = (asset: { units: string }) => Number(asset.units);
/** The chain writes "no power-down" as the maximum time. */
const NO_WITHDRAWAL = "1969-12-31T23:59:59";

async function getRewardFacts(): Promise<RewardFacts> {
  "use cache";
  cacheLife(GLOBAL_CACHE_LIFE);
  cacheTag("vote-rewards");
  const [fund, price, globals] = await Promise.all([
    hiveRpc.call("condenser_api.get_reward_fund", ["post"], rewardFundSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_current_median_history_price", [], priceSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_dynamic_global_properties", [], globalsSchema, RPC_OPTIONS),
  ]);
  return {
    recentClaims: fund.recent_claims,
    rewardBalanceHive: fund.reward_balance.amount,
    hbdPerHive: price.quote.amount > 0 ? price.base.amount / price.quote.amount : 0,
    votePowerReserveRate: globals.vote_power_reserve_rate ?? DEFAULT_VOTE_POWER_RESERVE_RATE,
  };
}

/** The ONE place a condenser account row becomes the vote maths' VotingAccount. */
export function toVotingAccount(row: z.infer<typeof accountsSchema>[number]): VotingAccount {
  return {
    vestingShares: satoshis(row.vesting_shares),
    delegatedVestingShares: satoshis(row.delegated_vesting_shares),
    receivedVestingShares: satoshis(row.received_vesting_shares),
    vestingWithdrawRate: satoshis(row.vesting_withdraw_rate),
    toWithdraw: row.to_withdraw,
    withdrawn: row.withdrawn,
    poweringDown: !row.next_vesting_withdrawal.startsWith(NO_WITHDRAWAL),
    votingManabar: { currentMana: row.voting_manabar.current_mana, lastUpdate: row.voting_manabar.last_update_time },
    downvoteManabar: { currentMana: row.downvote_manabar.current_mana, lastUpdate: row.downvote_manabar.last_update_time },
  };
}

async function getAccountFacts(account: string): Promise<{ voting: VotingAccount; rc: { maxRc: number; manabar: { currentMana: number; lastUpdate: number } } | null } | null> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(`vote-power:${account}`);
  const [accounts, rc] = await Promise.all([
    hiveRpc.call("condenser_api.get_accounts", [[account]], accountsSchema, RPC_OPTIONS),
    hiveRpc.call("rc_api.find_rc_accounts", { accounts: [account] }, rcSchema, RPC_OPTIONS).catch(() => null),
  ]);
  const row = accounts.find(({ name }) => name === account);
  if (!row) return null;
  const rcRow = rc?.rc_accounts.find((entry) => entry.account === account);
  return {
    voting: toVotingAccount(row),
    rc: rcRow ? { maxRc: rcRow.max_rc, manabar: { currentMana: rcRow.rc_manabar.current_mana, lastUpdate: rcRow.rc_manabar.last_update_time } } : null,
  };
}

/** The account's voting power now, or null when the account does not exist. Throws when no node answers. */
export async function getVotePower(account: string): Promise<VotePower | null> {
  if (!isAccountName(account)) return null;
  const [facts, rewards] = await Promise.all([getAccountFacts(account), getRewardFacts()]);
  return facts ? votePowerOf(facts.voting, rewards, facts.rc, new Date()) : null;
}

/** The account's one-click vote weights (100 % both ways until set). */
export async function getVotePreferences(account: string): Promise<VotePreferences> {
  const row = await getDb().votePreference.findUnique({ where: { account }, select: { upPercent: true, downPercent: true } });
  const parsed = votePreferencesSchema.safeParse(row);
  return parsed.success ? parsed.data : DEFAULT_VOTE_PREFERENCES;
}

/** Stores the account's one-click vote weights (`account` from the session). */
export async function saveVotePreferences(account: string, preferences: VotePreferences): Promise<void> {
  await getDb().votePreference.upsert({ where: { account }, create: { account, ...preferences }, update: preferences });
}

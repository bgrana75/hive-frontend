import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { z } from "zod";

import { assetSchema } from "@/domain/asset/asset";
import { contentKey } from "@/domain/content/content";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { toUserRef } from "@/domain/user/user";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import {
  DEFAULT_VOTE_POWER_RESERVE_RATE,
  DEFAULT_VOTE_PREFERENCES,
  parseVotersCursor,
  VOTERS_PAGE_SIZE,
  votersCursor,
  votePowerOf,
  votePreferencesSchema,
  type RewardFacts,
  type VotePower,
  type VotePreferences,
  type Voter,
  type VoterSort,
  type VotersPage,
  type VoteCounts,
  type VotersSummary,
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

/** The account's starting vote weights (100 % both ways until set). */
export async function getVotePreferences(account: string): Promise<VotePreferences> {
  const row = await getDb().votePreference.findUnique({ where: { account }, select: { upPercent: true, downPercent: true } });
  const parsed = votePreferencesSchema.safeParse(row);
  return parsed.success ? parsed.data : DEFAULT_VOTE_PREFERENCES;
}

/** Stores the account's starting vote weights (`account` from the session). */
export async function saveVotePreferences(account: string, preferences: VotePreferences): Promise<void> {
  await getDb().votePreference.upsert({ where: { account }, create: { account, ...preferences }, update: preferences });
}

// ---------------------------------------------------------------------------------------------
// Who voted: the list behind the payout amount. Public chain data, read only when someone opens
// it, from HafSQL by the post's id (hive_votes has (post_id, voter_id); the view, filtered by
// author and permlink, cannot use it and times out). Measured 2026-12-23 on a post with 689 votes:
// 6 ms on the server, about 175 ms per page round trip, about 0.2–0.8 s for the count.

const VOTERS_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 300 } as const;
const VOTERS_READ = { timeoutMs: 4_000, maxAttempts: 1 } as const;

/** Tag of one item's voters list; our own vote on it expires it (after-broadcast.data.ts). */
export const votersTag = (author: string, permlink: string) => `voters:${author}/${permlink}`;

/** The item's id in hivemind, by its unique (author_id, permlink_id) key; deleted items left out. */
const POST_ID = `SELECT hp.id FROM hivemind_app.hive_posts hp
  JOIN hivemind_app.hive_accounts a ON a.id = hp.author_id
  JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
  WHERE a.name = $1 AND pd.permlink = $2 AND hp.counter_deleted = 0`;

/** Current votes (a removed vote stays in hive_votes with weight 0). */
/** A current vote: a removed vote stays in hive_votes with weight 0. The one rule for lists and counts. */
const CURRENT_VOTE = "hv.vote_percent <> 0";

/** Current votes. */
const VOTES_OF_POST = `FROM hivemind_app.hive_votes hv
  JOIN hivemind_app.hive_accounts va ON va.id = hv.voter_id
  WHERE hv.post_id = (${POST_ID}) AND ${CURRENT_VOTE}`;

const VOTER_COLUMNS = `SELECT va.name AS voter, hv.vote_percent AS percent, hv.rshares::text AS rshares, hv.last_update`;

type VoterRow = { voter: string; percent: number; rshares: string; last_update: Date };

const toVoter = (row: VoterRow): Voter => ({
  voter: toUserRef(row.voter),
  weight: row.percent,
  rshares: Number(row.rshares),
  votedAt: row.last_update.toISOString(),
});

/** Each sort's order and its keyset condition (the cursor's key and account; zone-less times are UTC). */
const ORDER: Record<VoterSort, { by: string; after: string }> = {
  value: { by: "abs(hv.rshares) DESC, va.name DESC", after: "(abs(hv.rshares), va.name) < ($3::bigint, $4)" },
  newest: { by: "hv.last_update DESC, va.name DESC", after: "(hv.last_update, va.name) < ($3::timestamp, $4)" },
};

/** How many current votes the item has and their net rshares (the base of each vote's share). */
export async function getVotersSummary(author: string, permlink: string): Promise<VotersSummary> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  const [row] = await hafsql.query<{ total: number; net: string }>(
    `SELECT count(*)::int AS total, coalesce(sum(hv.rshares), 0)::text AS net ${VOTES_OF_POST}`,
    [author, permlink],
    VOTERS_READ,
  );
  return { total: row?.total ?? 0, netRshares: Number(row?.net ?? 0) };
}

/** One page of voters in `sort` order, after `cursor` (keyset); `next` is null at the end. */
export async function getVotersPage(author: string, permlink: string, sort: VoterSort, cursor: string | null): Promise<VotersPage> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  const order = ORDER[sort];
  const after = cursor ? parseVotersCursor(sort, cursor) : null;
  if (cursor && !after) return { voters: [], next: null };
  const rows = await hafsql.query<VoterRow>(
    `${VOTER_COLUMNS} ${VOTES_OF_POST} ${after ? `AND ${order.after}` : ""} ORDER BY ${order.by} LIMIT ${VOTERS_PAGE_SIZE + 1}`,
    after ? [author, permlink, after.key, after.voter] : [author, permlink],
    VOTERS_READ,
  );
  const voters = rows.slice(0, VOTERS_PAGE_SIZE).map(toVoter);
  return { voters, next: rows.length > VOTERS_PAGE_SIZE ? votersCursor(sort, voters[voters.length - 1]) : null };
}

/** The account's own current vote on the item, or null (pinned first in the list). */
export async function getVoterOf(author: string, permlink: string, account: string): Promise<Voter | null> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  const [row] = await hafsql.query<VoterRow>(`${VOTER_COLUMNS} ${VOTES_OF_POST} AND va.name = $3`, [author, permlink, account], VOTERS_READ);
  return row ? toVoter(row) : null;
}

/** Expires the item's voters list (after our own vote on it). Server Actions only. */
export function invalidateVoters(author: string, permlink: string): void {
  revalidateTag(votersTag(author, permlink), "max");
}

/**
 * Current votes per item for the items on screen (the count next to the arrows), in ONE query: the
 * items by their unique keys, then a count over hive_votes' (post_id, voter_id) index each. Read
 * live, never stored. Cached 60 s per item list (a feed page is the same list for everyone), tagged
 * per item so our own vote expires it. Measured 2026-12-23 (docs/HAFSQL_NOTES.md §12b): 40 of the
 * most-voted recent posts (57,767 votes) 350 ms cold / 207 ms warm; 200 recent items 174–183 ms.
 * `targets` must be sorted by the caller (the cache key) and at most MAX_VOTE_COUNT_TARGETS.
 */
export async function getVoteCounts(targets: readonly { author: string; permlink: string }[]): Promise<VoteCounts> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(...targets.map(({ author, permlink }) => votersTag(author, permlink)));
  const rows = await hafsql.query<{ author: string; permlink: string; votes: number }>(
    `SELECT k.author, k.permlink,
       (SELECT count(*) FROM hivemind_app.hive_votes hv WHERE hv.post_id = hp.id AND ${CURRENT_VOTE})::int AS votes
     FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
     JOIN hivemind_app.hive_accounts a ON a.name = k.author
     JOIN hivemind_app.hive_permlink_data pd ON pd.permlink = k.permlink
     JOIN hivemind_app.hive_posts hp ON hp.author_id = a.id AND hp.permlink_id = pd.id AND hp.counter_deleted = 0`,
    [targets.map(({ author }) => author), targets.map(({ permlink }) => permlink)],
    VOTERS_READ,
  );
  return Object.fromEntries(rows.map((row) => [contentKey(row.author, row.permlink), row.votes]));
}

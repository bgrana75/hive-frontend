import "server-only";

import { cacheLife, cacheTag, revalidateTag, updateTag } from "next/cache";
import { z } from "zod";

import { assetSchema } from "@/domain/asset/asset";
import { BRIDGE_OPTIONS } from "@/domain/content/bridge.data";
import { contentKey } from "@/domain/content/content";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { REFUSED, refusable, shortenOnFallback, unlessRefused, type Refused } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { chainTimeSchema } from "@/lib/hive-time";
import { getDb } from "@/server/db";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import {
  DEFAULT_VOTE_POWER_RESERVE_RATE,
  DEFAULT_VOTE_PREFERENCES,
  parseVotersCursor,
  VOTERS_PAGE_SIZE,
  votersCursor,
  votePowerOf,
  votePreferencesSchema,
  viewerManaOf,
  type RewardFacts,
  type VotePower,
  type VotePreferences,
  type Voter,
  type VoterSort,
  type VotersPage,
  type VoteCounts,
  type VotersSummary,
  type VotingAccount,
  type ViewerMana,
} from "./vote";

/**
 * The votes DAL: the chain facts behind a vote estimate, read from Hive API nodes (HafSQL has no
 * live manabars), turned into a VotePower by the one function in vote.ts. Never one call per card:
 * the browser asks once per page, when the viewer first votes or opens the weight control.
 *
 * - The reward fund, price feed and reserve rate are the same for everyone and move slowly: one
 *   read per 5 minutes for the whole site.
 * - The viewer's account and Resource Credits: cached 30 s per account (a vote changes the mana by
 *   at most 2 %; the badge's estimate needs no more precision than that), expired by the account's
 *   own posting actions (after-broadcast.data.ts). The same read feeds the header's resource bars.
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

/** The reward pool facts (cached 60 s), or `ReadRefusedError` when the Hive API refused them now. */
async function getRewardFacts(): Promise<RewardFacts> {
  return unlessRefused("vote.rewards", await cachedRewardFacts());
}

async function cachedRewardFacts(): Promise<RewardFacts | Refused> {
  "use cache";
  cacheLife(GLOBAL_CACHE_LIFE);
  cacheTag("vote-rewards");
  return refusable("vote.rewards", readRewardFacts, REFUSED);
}

async function readRewardFacts(): Promise<RewardFacts> {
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

/** Tag of the account's chain facts (manabars, RC). */
const votePowerTag = (account: string) => `vote-power:${account}`;

type AccountVoteFacts = { voting: VotingAccount; rc: { maxRc: number; manabar: { currentMana: number; lastUpdate: number } } | null };

/** The account's manabars and RC, null for no such account, or `ReadRefusedError` when the Hive API refused them now. */
async function getAccountFacts(account: string): Promise<AccountVoteFacts | null> {
  return unlessRefused("vote.account", await cachedAccountFacts(account));
}

async function cachedAccountFacts(account: string): Promise<AccountVoteFacts | null | Refused> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(votePowerTag(account));
  return refusable("vote.account", () => readAccountFacts(account), REFUSED);
}

async function readAccountFacts(account: string): Promise<AccountVoteFacts | null> {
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

/** Expires the account's chain facts so the next read is fresh (after its own posting action: every one spends RC). Server Actions only (updateTag). */
export function invalidateVotePower(account: string): void {
  updateTag(votePowerTag(account));
}

/**
 * The account's resource bars (voting power, Resource Credits) as stored manabars, for the header;
 * the browser computes the level at each moment. Null when the account does not exist. Throws
 * when no node answers.
 */
export async function getViewerMana(account: string): Promise<ViewerMana | null> {
  if (!isAccountName(account)) return null;
  const facts = await getAccountFacts(account);
  return facts ? viewerManaOf(facts.voting, facts.rc) : null;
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

/**
 * A current vote: a removed vote stays in hive_votes (and in get_active_votes) with weight 0. The one
 * rule for lists, counts and the Hive API fallback: SQL and its in-memory twin, kept side by side.
 */
const CURRENT_VOTE = "hv.vote_percent <> 0";
const isCurrentVote = (percent: number) => percent !== 0;

/** Current votes. */
const VOTES_OF_POST = `FROM hivemind_app.hive_votes hv
  JOIN hivemind_app.hive_accounts va ON va.id = hv.voter_id
  WHERE hv.post_id = (${POST_ID}) AND ${CURRENT_VOTE}`;

const VOTER_COLUMNS = `SELECT va.name AS voter, hv.vote_percent AS percent, hv.rshares::text AS rshares, hv.last_update`;

export type VoterRow = { voter: string; percent: number; rshares: string; last_update: Date };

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

/** `condenser_api.get_active_votes`: every vote on an item, with its weight, rshares and time. */
const activeVotesSchema = z.array(
  z.object({
    voter: z.string(),
    percent: z.number().int(),
    rshares: z.union([z.number(), z.string()]).transform(String),
    time: chainTimeSchema,
  }),
);

/**
 * The item's current votes from a Hive API node (the fallback; one call returns them all), as the
 * rows the HafSQL query gives. A removed vote (weight 0) is left out, as in hive_votes.
 */
async function chainVoterRows(author: string, permlink: string): Promise<VoterRow[]> {
  const votes = await hiveRpc.call("condenser_api.get_active_votes", [author, permlink], activeVotesSchema, BRIDGE_OPTIONS);
  return votes.filter(({ percent }) => isCurrentVote(percent)).map(({ voter, percent, rshares, time }) => ({ voter, percent, rshares, last_update: time }));
}

/** The sort key ORDER uses, for rows sorted in memory (the fallback): bigger first, then name descending. */
const sortKeyOf = (sort: VoterSort, row: VoterRow): bigint => (sort === "value" ? absBigInt(BigInt(row.rshares)) : BigInt(row.last_update.getTime()));
const absBigInt = (value: bigint) => (value < BigInt(0) ? -value : value);
const compareKeys = (a: [bigint, string], b: [bigint, string]) => (a[0] !== b[0] ? (a[0] > b[0] ? -1 : 1) : a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0);

/**
 * One page of `rows` in `sort` order after the keyset `after`, exactly as ORDER does it in SQL
 * (names compared by code unit, as `COLLATE "C"`). Pure; for the fallback, which has every vote.
 */
export function voterRowsPage(rows: readonly VoterRow[], sort: VoterSort, after: { key: string; voter: string } | null, size: number): VoterRow[] {
  const keyed = rows.map((row) => ({ row, key: [sortKeyOf(sort, row), row.voter] as [bigint, string] }));
  const start: [bigint, string] | null = after ? [sort === "value" ? BigInt(after.key) : BigInt(new Date(after.key).getTime()), after.voter] : null;
  return keyed
    .filter(({ key }) => start === null || compareKeys(key, start) > 0)
    .sort((a, b) => compareKeys(a.key, b.key))
    .slice(0, size)
    .map(({ row }) => row);
}

/**
 * How many current votes the item has and their net rshares (the base of each vote's share). The
 * voters reads throw `ReadRefusedError` when they were refused now (the list says it is unavailable).
 */
export async function getVotersSummary(author: string, permlink: string): Promise<VotersSummary> {
  return unlessRefused("vote.votersSummary", await cachedVotersSummary(author, permlink));
}

async function cachedVotersSummary(author: string, permlink: string): Promise<VotersSummary | Refused> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  return refusable("vote.votersSummary", () => readVotersSummary(author, permlink), REFUSED);
}

async function readVotersSummary(author: string, permlink: string): Promise<VotersSummary> {
  const { value, source } = await readWithFallback<VotersSummary>({
    name: "vote.votersSummary",
    budget: "list",
    primary: async () => {
      const [row] = await hafsql.query<{ total: number; net: string }>(
        `SELECT count(*)::int AS total, coalesce(sum(hv.rshares), 0)::text AS net ${VOTES_OF_POST}`,
        [author, permlink],
        VOTERS_READ,
      );
      return { total: row?.total ?? 0, netRshares: Number(row?.net ?? 0) };
    },
    fallback: async () => {
      const rows = await chainVoterRows(author, permlink);
      return { total: rows.length, netRshares: Number(rows.reduce((sum, row) => sum + BigInt(row.rshares), BigInt(0))) };
    },
  });
  shortenOnFallback(source);
  return value;
}

/** One page of voters in `sort` order, after `cursor` (keyset); `next` is null at the end. */
export async function getVotersPage(author: string, permlink: string, sort: VoterSort, cursor: string | null): Promise<VotersPage> {
  return unlessRefused("vote.votersPage", await cachedVotersPage(author, permlink, sort, cursor));
}

async function cachedVotersPage(author: string, permlink: string, sort: VoterSort, cursor: string | null): Promise<VotersPage | Refused> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  return refusable("vote.votersPage", () => readVotersPage(author, permlink, sort, cursor), REFUSED);
}

async function readVotersPage(author: string, permlink: string, sort: VoterSort, cursor: string | null): Promise<VotersPage> {
  const order = ORDER[sort];
  const after = cursor ? parseVotersCursor(sort, cursor) : null;
  if (cursor && !after) return { voters: [], next: null };
  const { value: rows, source } = await readWithFallback<VoterRow[]>({
    name: "vote.votersPage",
    budget: "list",
    primary: () =>
      hafsql.query<VoterRow>(
        `${VOTER_COLUMNS} ${VOTES_OF_POST} ${after ? `AND ${order.after}` : ""} ORDER BY ${order.by} LIMIT ${VOTERS_PAGE_SIZE + 1}`,
        after ? [author, permlink, after.key, after.voter] : [author, permlink],
        VOTERS_READ,
      ),
    fallback: async () => voterRowsPage(await chainVoterRows(author, permlink), sort, after, VOTERS_PAGE_SIZE + 1),
  });
  shortenOnFallback(source);
  const voters = rows.slice(0, VOTERS_PAGE_SIZE).map(toVoter);
  return { voters, next: rows.length > VOTERS_PAGE_SIZE ? votersCursor(sort, voters[voters.length - 1]) : null };
}

/** The account's own current vote on the item, or null (pinned first in the list; also when refused now). */
export async function getVoterOf(author: string, permlink: string, account: string): Promise<Voter | null> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(votersTag(author, permlink));
  return refusable("vote.voterOf", () => readVoterOf(author, permlink, account), null);
}

async function readVoterOf(author: string, permlink: string, account: string): Promise<Voter | null> {
  const { value: row, source } = await readWithFallback<VoterRow | null>({
    name: "vote.voterOf",
    budget: "list",
    primary: async () => (await hafsql.query<VoterRow>(`${VOTER_COLUMNS} ${VOTES_OF_POST} AND va.name = $3`, [author, permlink, account], VOTERS_READ))[0] ?? null,
    fallback: async () => (await chainVoterRows(author, permlink)).find(({ voter }) => voter === account) ?? null,
  });
  shortenOnFallback(source);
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
 * No Hive API fallback on purpose: it would be one get_active_votes per item (up to the whole
 * list, each returning every vote), and the mirror does not keep vote counts. When HafSQL is down the
 * route answers 503; for an anonymous request it is never asked (a signed-in reader's cached answer
 * still serves), and the route answers "no counts": null, the refusal value (also when HafSQL is
 * busy). Badges then show no number.
 */
export async function getVoteCounts(targets: readonly { author: string; permlink: string }[]): Promise<VoteCounts | null> {
  "use cache";
  cacheLife(VOTERS_CACHE_LIFE);
  cacheTag(...targets.map(({ author, permlink }) => votersTag(author, permlink)));
  return refusable("vote.counts", () => readVoteCounts(targets), null);
}

async function readVoteCounts(targets: readonly { author: string; permlink: string }[]): Promise<VoteCounts> {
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

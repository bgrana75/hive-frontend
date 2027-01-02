import "server-only";

import { cacheLife, cacheTag, updateTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import { assetSchema, unitsOf, vestsToHp, type VestingRatio } from "@/domain/asset/asset";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getSession } from "@/domain/session/session.data";
import { refusable, shortenOnFallback } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { amountOf } from "@/domain/wallet/wallet";
import { getVestingRatio } from "@/domain/wallet/wallet.data";
import { chainTimeText, fromChainTime } from "@/lib/hive-time";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";
import { logUnlessRefused, ReadRefusedError } from "@/server/refusal";
import { createLogger } from "@/server/logger";

import {
  announcementLinkOf,
  CHAIN_PROPOSAL_STATUS,
  dailyBudgetOf,
  feedPrice,
  fundingOf,
  GOVERNANCE,
  GOVERNANCE_TAGS,
  governanceViewerTag,
  lastBlockAge,
  parseProposalCursor,
  parseWitnessCursor,
  proposalCursor,
  proposalPeople,
  proposalPostUrl,
  proposalStatusOf,
  totalPayOf,
  witnessCursor,
  witnessStatus,
  type Funding,
  type FundingFacts,
  type Proposal,
  type ProposalPage,
  type ProposalTab,
  type ViewerGovernance,
  type Witness,
  type WitnessPage,
} from "./governance";

/**
 * The governance DAL. Sources, measured 2026-12-28 from this machine against api.hive.blog and the
 * public HafSQL node (docs/HAFSQL_NOTES.md §19):
 * - Witnesses: Hive RPC `condenser_api.get_witnesses_by_vote` (100 in 0.5 s, 97 KB). HafSQL has no
 *   `hafsql` view of current witnesses (only the block explorer's own tables), and the RPC row
 *   carries everything the list shows (votes, version, last block, missed blocks, feed, key, URL).
 *   The head block for "last block" ages comes from the same moment's `get_dynamic_global_properties`.
 * - Proposals: Hive RPC `database_api.list_proposals` by total votes (0.3 s); the funding facts
 *   are the active list plus the treasury's HBD (`condenser_api.get_accounts`, 0.27 s).
 * - The viewer: `condenser_api.get_accounts` for `witness_votes` and `proxy` (0.27 s; HafSQL has
 *   no current-votes view by voter), and HafSQL `hafsql.proposal_approvals` for proposal votes
 *   (170 ms) with `database_api.list_proposal_votes` as the fallback (0.5 s).
 *
 * Caching: the public lists 3 minutes (`GOVERNANCE_TAGS`), expire 4 minutes so they stay out of the
 * build's prerender (as the feeds, post.data.ts); the viewer's state 30 s per account
 * (`governanceViewerTag`), expired by their own votes through `refreshGovernance`.
 */

const log = createLogger("governance");

const LIST_CACHE_LIFE = { stale: 30, revalidate: 180, expire: 240 } as const;
const VIEWER_CACHE_LIFE = { stale: 15, revalidate: 30, expire: 120 } as const;
const RPC_OPTIONS = { timeoutMs: 6_000 } as const;
const READ_OPTIONS = { timeoutMs: 3_000, maxAttempts: 1 } as const;

const bigNumber = z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]).transform(String);

/** `condenser_api.get_witnesses_by_vote` / `get_witness_by_account` rows (only what the list reads). Exported for tests. */
export const witnessRowSchema = z.object({
  owner: z.string(),
  url: z.string().catch(""),
  votes: bigNumber,
  total_missed: z.number().int().nonnegative(),
  last_confirmed_block_num: z.number().int().nonnegative(),
  signing_key: z.string(),
  hbd_exchange_rate: z.object({ base: assetSchema, quote: assetSchema }).nullable().catch(null),
  last_hbd_exchange_update: chainTimeText.catch("1970-01-01T00:00:00"),
  running_version: z.string().catch(""),
});
export type WitnessRow = z.infer<typeof witnessRowSchema>;

const headSchema = z.object({ head_block_number: z.number().int().positive(), time: chainTimeText });

/** `database_api.list_proposals` rows. Exported for tests. */
export const proposalRowSchema = z.object({
  id: z.number().int().nonnegative(),
  creator: z.string(),
  receiver: z.string(),
  start_date: chainTimeText,
  end_date: chainTimeText,
  daily_pay: assetSchema,
  subject: z.string(),
  permlink: z.string(),
  total_votes: bigNumber,
  status: z.string(),
});
export type ProposalRow = z.infer<typeof proposalRowSchema>;
const proposalListSchema = z.object({ proposals: z.array(proposalRowSchema) });

const treasurySchema = z.array(z.object({ name: z.string(), hbd_balance: assetSchema }));
const viewerAccountSchema = z.array(z.object({ name: z.string(), witness_votes: z.array(z.string()), proxy: z.string() }));
const proposalVotesSchema = z.object({
  proposal_votes: z.array(z.object({ voter: z.string(), proposal: z.object({ id: z.number().int().nonnegative() }) })),
});

/** Never a time before 1971 as a feed date: the chain writes the epoch for "never". */
const NEVER = Date.UTC(1971, 0, 1);

/** The ONE place a witness row becomes a `Witness`. Exported for tests (fixtures are trimmed real responses). */
export function toWitness(row: WitnessRow, rank: number | null, headBlock: number, ratio: VestingRatio): Witness {
  const age = lastBlockAge(row.last_confirmed_block_num, headBlock);
  const feedAt = fromChainTime(row.last_hbd_exchange_update);
  const rate = row.hbd_exchange_rate;
  const price = rate && rate.base.symbol === "HBD" && rate.quote.symbol === "HIVE" ? feedPrice(unitsOf(rate.base), unitsOf(rate.quote)) : null;
  return {
    rank,
    account: toUserRef(row.owner),
    votesHp: amountOf(vestsToHp(BigInt(row.votes), ratio), "HP"),
    version: row.running_version,
    missedBlocks: row.total_missed,
    lastBlockAgeSeconds: age,
    feed: price && feedAt.getTime() > NEVER ? { price, updatedAt: feedAt.toISOString() } : null,
    status: witnessStatus(row.signing_key, age),
    announcement: announcementLinkOf(row.url),
  };
}

/** The ONE place a proposal row becomes a `Proposal`. Exported for tests. */
export function toProposal(row: ProposalRow, ratio: VestingRatio, funding: ReadonlyMap<number, Funding>): Proposal {
  const status = proposalStatusOf(row.status);
  const start = fromChainTime(row.start_date);
  const end = fromChainTime(row.end_date);
  const daily = unitsOf(row.daily_pay);
  return {
    id: row.id,
    title: row.subject,
    postUrl: proposalPostUrl(row.creator, row.permlink),
    ...proposalPeople(row.creator, row.receiver),
    dailyPay: amountOf(daily, "HBD"),
    totalPay: amountOf(totalPayOf(daily, start, end), "HBD"),
    start: start.toISOString(),
    end: end.toISOString(),
    votesHp: amountOf(vestsToHp(BigInt(row.total_votes), ratio), "HP"),
    status,
    isReturn: row.id === GOVERNANCE.returnProposalId,
    funding: status === "active" ? (funding.get(row.id) ?? "unfunded") : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Witnesses

/**
 * A page of witnesses by votes: the top 100 first, then the next 100 after `cursor`. Null when the
 * Hive API refused the reads now (an expected refusal: the page shows its error notice). Throws when
 * no node answers.
 */
export async function getWitnessPage(cursor: string | null): Promise<WitnessPage | null> {
  await connection();
  return cachedWitnessPage(cursor && parseWitnessCursor(cursor) ? cursor : null);
}

async function cachedWitnessPage(cursor: string | null): Promise<WitnessPage | null> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(GOVERNANCE_TAGS.witnesses);
  return refusable("governance.witnesses", () => readWitnessPage(cursor), null);
}

async function readWitnessPage(cursor: string | null): Promise<WitnessPage> {
  const after = cursor ? parseWitnessCursor(cursor) : null;
  const size = GOVERNANCE.witnessPageSize;
  // The call starts AT `from` (inclusive): ask one more and drop the cursor's own row.
  const [rows, head, ratio] = await Promise.all([
    hiveRpc.call("condenser_api.get_witnesses_by_vote", [after?.account ?? "", after ? size + 1 : size], z.array(witnessRowSchema), RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_dynamic_global_properties", [], headSchema, RPC_OPTIONS),
    getVestingRatio(),
  ]);
  const page = after && rows[0]?.owner === after.account ? rows.slice(1) : rows.slice(0, size);
  const firstRank = (after?.rank ?? 0) + 1;
  const witnesses = page.map((row, index) => toWitness(row, firstRank + index, head.head_block_number, ratio));
  const last = witnesses.at(-1);
  return {
    witnesses,
    cursor: page.length >= size && last?.rank ? witnessCursor(last.rank, last.account.name) : null,
    asOf: fromChainTime(head.time).toISOString(),
  };
}

/**
 * One witness by account name (the search box, for a name outside the pages read): `witness` null
 * when it is not a witness; the whole answer null when the Hive API refused the reads now.
 */
export async function findWitness(name: string): Promise<{ witness: Witness | null; asOf: string } | null> {
  await connection();
  if (!isAccountName(name)) return { witness: null, asOf: new Date().toISOString() };
  return cachedWitness(name);
}

async function cachedWitness(name: string): Promise<{ witness: Witness | null; asOf: string } | null> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(GOVERNANCE_TAGS.witnesses);
  return refusable("governance.witness", () => readWitness(name), null);
}

async function readWitness(name: string): Promise<{ witness: Witness | null; asOf: string }> {
  const [row, head, ratio] = await Promise.all([
    hiveRpc.call("condenser_api.get_witness_by_account", [name], witnessRowSchema.nullable(), RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_dynamic_global_properties", [], headSchema, RPC_OPTIONS),
    getVestingRatio(),
  ]);
  return { witness: row ? toWitness(row, null, head.head_block_number, ratio) : null, asOf: fromChainTime(head.time).toISOString() };
}

/**
 * The witnesses named (the viewer's votes, at most 30) with their rank, for "Your votes": the pages
 * by votes are walked from the top, through the same cached pages the list and Load more read
 * (usually already cached), up to `GOVERNANCE.votedWitnessPages`; any name still missing is read by
 * name in one call and has no rank. Each page returned holds only the named witnesses it had. A name
 * that is not a witness is left out. Null when the Hive API refused a read now.
 */
export async function getVotedWitnesses(names: readonly string[]): Promise<WitnessPage[] | null> {
  await connection();
  const wanted = new Set(names.filter(isAccountName));
  const found: WitnessPage[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < GOVERNANCE.votedWitnessPages && wanted.size > 0; page++) {
    const read: WitnessPage | null = await cachedWitnessPage(cursor);
    if (!read) return null;
    const witnesses = read.witnesses.filter((witness) => wanted.delete(witness.account.name));
    if (witnesses.length > 0) found.push({ witnesses, cursor: null, asOf: read.asOf });
    if (!read.cursor) break;
    cursor = read.cursor;
  }
  if (wanted.size > 0) {
    const rest = await cachedWitnessesByName([...wanted].sort().join(","));
    if (!rest) return null;
    if (rest.witnesses.length > 0) found.push(rest);
  }
  return found;
}

/** Witnesses by name (comma-joined, sorted: the cache key), without a rank. */
async function cachedWitnessesByName(names: string): Promise<WitnessPage | null> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(GOVERNANCE_TAGS.witnesses);
  return refusable("governance.witnessesByName", () => readWitnessesByName(names.split(",")), null);
}

async function readWitnessesByName(names: string[]): Promise<WitnessPage> {
  const [{ witnesses }, head, ratio] = await Promise.all([
    // database_api's rows carry the same fields (assets as NAI objects, which assetSchema reads).
    hiveRpc.call("database_api.find_witnesses", { owners: names }, z.object({ witnesses: z.array(witnessRowSchema) }), RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_dynamic_global_properties", [], headSchema, RPC_OPTIONS),
    getVestingRatio(),
  ]);
  return {
    witnesses: witnesses.map((row) => toWitness(row, null, head.head_block_number, ratio)),
    cursor: null,
    asOf: fromChainTime(head.time).toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------
// Proposals

/**
 * A page of proposals in a status tab, most votes first. Null when the Hive API refused the reads now
 * (the page shows its error notice). Throws when no node answers.
 */
export async function getProposalPage(tab: ProposalTab, cursor: string | null): Promise<ProposalPage | null> {
  await connection();
  return cachedProposalPage(tab, cursor && parseProposalCursor(cursor) ? cursor : null);
}

async function cachedProposalPage(tab: ProposalTab, cursor: string | null): Promise<ProposalPage | null> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(GOVERNANCE_TAGS.proposals);
  return refusable("governance.proposals", () => readProposalPage(tab, cursor), null);
}

async function readProposalPage(tab: ProposalTab, cursor: string | null): Promise<ProposalPage> {
  const after = cursor ? parseProposalCursor(cursor) : null;
  const size = GOVERNANCE.proposalPageSize;
  const [list, funding, ratio] = await Promise.all([
    hiveRpc.call(
      "database_api.list_proposals",
      {
        // by_total_votes starts AT [votes, id] (inclusive): ask one more and drop the cursor's own row.
        start: after ? [after.votes, after.id] : [],
        limit: after ? size + 1 : size,
        order: "by_total_votes",
        order_direction: "descending",
        status: CHAIN_PROPOSAL_STATUS[tab],
      },
      proposalListSchema,
      RPC_OPTIONS,
    ),
    cachedFunding().then((funding) => funding ?? Promise.reject(new ReadRefusedError("governance.funding", "busy"))),
    getVestingRatio(),
  ]);
  const rows = after && list.proposals[0]?.id === after.id ? list.proposals.slice(1) : list.proposals.slice(0, size);
  const last = rows.at(-1);
  return {
    proposals: rows.map((row) => toProposal(row, ratio, funding.byId)),
    cursor: rows.length >= size && last ? proposalCursor(last.total_votes, last.id) : null,
    asOf: new Date().toISOString(),
  };
}

/** The funding line and the day's budget (the page's header). Null parts when their read failed; never throws. */
export async function getFundingFacts(): Promise<FundingFacts> {
  await connection();
  try {
    return (await cachedFunding())?.facts ?? { thresholdHp: null, dailyBudget: null };
  } catch (error) {
    log.error(`funding read failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { thresholdHp: null, dailyBudget: null };
  }
}

interface FundingRead {
  facts: FundingFacts;
  byId: Map<number, Funding>;
}

/** The funding read, or null when the Hive API refused it now (the header shows no funding line). */
async function cachedFunding(): Promise<FundingRead | null> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(GOVERNANCE_TAGS.proposals);
  return refusable("governance.funding", readFunding, null);
}

async function readFunding(): Promise<FundingRead> {
  const [active, treasury, ratio] = await Promise.all([
    hiveRpc.call(
      "database_api.list_proposals",
      { start: [], limit: 1_000, order: "by_total_votes", order_direction: "descending", status: "active" },
      proposalListSchema,
      RPC_OPTIONS,
    ),
    hiveRpc.call("condenser_api.get_accounts", [[GOVERNANCE.treasuryAccount]], treasurySchema, RPC_OPTIONS).catch((error: unknown) => {
      logUnlessRefused(log, "treasury read", error);
      return null;
    }),
    getVestingRatio(),
  ]);
  const hbd = treasury?.[0]?.hbd_balance;
  const budget = hbd && hbd.symbol === "HBD" ? dailyBudgetOf(unitsOf(hbd)) : null;
  const returnRow = active.proposals.find((row) => row.id === GOVERNANCE.returnProposalId);
  const byId = fundingOf(
    active.proposals.map((row) => ({ id: row.id, dailyPayUnits: unitsOf(row.daily_pay), votes: BigInt(row.total_votes) })),
    GOVERNANCE.returnProposalId,
    budget,
  );
  return {
    facts: {
      thresholdHp: returnRow ? amountOf(vestsToHp(BigInt(returnRow.total_votes), ratio), "HP") : null,
      dailyBudget: budget === null ? null : amountOf(budget, "HBD"),
    },
    byId,
  };
}

// ---------------------------------------------------------------------------------------------
// The viewer (per user: never part of a cached page; read by the browser, /api/viewer/governance)

export type ViewerGovernanceResult = { status: "ok"; governance: ViewerGovernance } | { status: "not-logged-in" | "rate-limited" | "unavailable" };

/** The logged-in viewer's witness votes, proxy and proposal votes. */
export async function getViewerGovernance(): Promise<ViewerGovernanceResult> {
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const { account } = session;
  if (!(await hitRateLimit("viewerState", `account:${account}`)).allowed) return { status: "rate-limited" };
  try {
    const governance = await cachedViewerGovernance(account);
    return governance ? { status: "ok", governance } : { status: "unavailable" };
  } catch (error) {
    log.error(`viewer governance read failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { status: "unavailable" };
  }
}

async function cachedViewerGovernance(account: string): Promise<ViewerGovernance | null> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(governanceViewerTag(account));
  return refusable("governance.viewer", () => readViewerGovernance(account), null);
}

async function readViewerGovernance(account: string): Promise<ViewerGovernance> {
  const [accounts, proposals] = await Promise.all([
    hiveRpc.call("condenser_api.get_accounts", [[account]], viewerAccountSchema, RPC_OPTIONS),
    readWithFallback<number[]>({
      name: "governance.proposalVotes",
      budget: "viewer",
      // A view over the block explorer's current votes, by voter: 170 ms for an account with 149 votes.
      primary: async () =>
        (await hafsql.query<{ proposal_id: number }>(`SELECT proposal_id FROM hafsql.proposal_approvals WHERE voter = $1`, [account], READ_OPTIONS)).map(
          (row) => row.proposal_id,
        ),
      // Votes on proposals that can still be paid (active and upcoming): at most a few dozen.
      fallback: async () => {
        const { proposal_votes } = await hiveRpc.call(
          "database_api.list_proposal_votes",
          { start: [account], limit: 100, order: "by_voter_proposal", order_direction: "ascending", status: "votable" },
          proposalVotesSchema,
          RPC_OPTIONS,
        );
        return proposal_votes.filter((vote) => vote.voter === account).map((vote) => vote.proposal.id);
      },
    }),
  ]);
  shortenOnFallback(proposals.source);
  const row = accounts[0];
  return {
    account,
    witnessVotes: row?.name === account ? [...row.witness_votes].sort() : [],
    proxy: row?.proxy ? row.proxy : null,
    proposalVotes: [...new Set(proposals.value)].sort((a, b) => a - b),
  };
}

/**
 * After the viewer's own vote: their state and the public list it changed expire, so the next read
 * (the page's refresh) shows the chain's new totals.
 */
export function invalidateGovernance(account: string, list: keyof typeof GOVERNANCE_TAGS): void {
  updateTag(governanceViewerTag(account));
  updateTag(GOVERNANCE_TAGS[list]);
}

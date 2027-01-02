import { z } from "zod";

import { assetSchema, unitsOf, vestsToHp, type VestingRatio } from "@/domain/asset/asset";
import { toUserRef } from "@/domain/user/user";
import { amountOf } from "@/domain/wallet/wallet";
import { chainTimeText, fromChainTime } from "@/lib/hive-time";

import {
  announcementLinkOf,
  dailyBudgetOf,
  feedPrice,
  fundingOf,
  GOVERNANCE,
  lastBlockAge,
  proposalPeople,
  proposalPostUrl,
  proposalStatusOf,
  totalPayOf,
  witnessStatus,
  type Funding,
  type Proposal,
  type Witness,
} from "./governance";

/**
 * The Hive API's witness, proposal and account rows and the ONE mapper of each to its DTO. Pure, so
 * the server's DAL (governance.data.ts) and the reader's browser (src/client-chain/governance-reads.ts)
 * build the same `Witness` and `Proposal`.
 */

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

/** `condenser_api.get_accounts` rows, only an account's witness votes and proxy ("" for none). */
export const governanceAccountsSchema = z.array(z.object({ name: z.string(), witness_votes: z.array(z.string()), proxy: z.string() }));

/** Never a time before 1971 as a feed date: the chain writes the epoch for "never". */
const NEVER = Date.UTC(1971, 0, 1);

/** The ONE place a witness row becomes a `Witness`. */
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

/** The ONE place a proposal row becomes a `Proposal`. `funding` null when the funding line was not read. */
export function toProposal(row: ProposalRow, ratio: VestingRatio, funding: ReadonlyMap<number, Funding> | null): Proposal {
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
    // `funding` null: not known (not read), so none is shown.
    funding: status === "active" && funding ? (funding.get(row.id) ?? "unfunded") : null,
  };
}

/** The HAF block explorer's witness (`GET /hafbe-api/witnesses/{name}`): what a `Witness` needs, with its rank. */
export const hafbeWitnessSchema = z.object({
  witness_name: z.string(),
  rank: z.number().int().positive().nullable().catch(null),
  url: z.string().nullable().catch(""),
  vests: bigNumber,
  missed_blocks: z.number().int().nonnegative().catch(0),
  last_confirmed_block_num: z.number().int().nonnegative().catch(0),
  signing_key: z.string().catch(""),
  price_feed: z.number().nonnegative().nullable().catch(null),
  feed_updated_at: z.string().nullable().catch(null),
  version: z.string().nullable().catch(""),
});
export type HafbeWitness = z.infer<typeof hafbeWitnessSchema>;

/** An explorer witness as the Hive API's row, so the ONE `toWitness` maps it (its price feed is a number of HBD per HIVE). */
export function witnessRowOfHafbe(witness: HafbeWitness): WitnessRow {
  const feedAt = witness.feed_updated_at?.slice(0, 19) ?? "";
  return witnessRowSchema.parse({
    owner: witness.witness_name,
    url: witness.url ?? "",
    votes: witness.vests,
    total_missed: witness.missed_blocks,
    last_confirmed_block_num: witness.last_confirmed_block_num,
    signing_key: witness.signing_key,
    hbd_exchange_rate: witness.price_feed ? { base: `${witness.price_feed.toFixed(3)} HBD`, quote: "1.000 HIVE" } : null,
    last_hbd_exchange_update: feedAt,
    running_version: witness.version ?? "",
  });
}

/** `database_api.list_proposal_votes` by voter: each vote with its whole proposal (rows past the voter are other voters'). */
export const proposalVoteRowsSchema = z.object({ proposal_votes: z.array(z.object({ voter: z.string(), proposal: proposalRowSchema })) });

/** `condenser_api.get_accounts` for the treasury's HBD (the funding line's budget). */
export const treasuryAccountsSchema = z.array(z.object({ name: z.string(), hbd_balance: assetSchema }));

/** The funding of ACTIVE proposals from their rows and the treasury's HBD (unknown: the line alone decides), and the day's budget. */
export function fundingOfRows(active: readonly ProposalRow[], treasuryHbd: z.infer<typeof assetSchema> | undefined): { byId: Map<number, Funding>; budget: bigint | null } {
  const budget = treasuryHbd && treasuryHbd.symbol === "HBD" ? dailyBudgetOf(unitsOf(treasuryHbd)) : null;
  const byId = fundingOf(
    active.map((row) => ({ id: row.id, dailyPayUnits: unitsOf(row.daily_pay), votes: BigInt(row.total_votes) })),
    GOVERNANCE.returnProposalId,
    budget,
  );
  return { byId, budget };
}

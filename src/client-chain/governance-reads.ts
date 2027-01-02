import { z } from "zod";

import { vestingGlobalsSchema, vestingRatioOf, type VestingRatio } from "@/domain/asset/asset";
import { GOVERNANCE, type Proposal, type WitnessPage } from "@/domain/governance/governance";
import {
  fundingOfRows,
  governanceAccountsSchema,
  hafbeWitnessSchema,
  proposalRowSchema,
  proposalVoteRowsSchema,
  toProposal,
  toWitness,
  treasuryAccountsSchema,
  witnessRowOfHafbe,
} from "@/domain/governance/governance-map";
import {
  HAFBE_VOTER_SORT,
  hafbeVotersSchema,
  toWitnessVotersPage,
  voterPageOf,
  WITNESS_VOTERS_PAGE_SIZE,
  type WitnessVoterSort,
  type WitnessVotersPage,
} from "@/domain/governance/witness-voters";

import { hafbeApi, type HafbeApi } from "./hafbe-api";
import { HiveApiError, hiveApi, type HiveApi } from "./hive-api";

/**
 * Governance read by the reader's browser (docs/HAFSQL_NOTES.md §19, §20): nothing here reaches our
 * server, so any reader, logged in or not, costs it nothing.
 */

/** The share price changes slowly: one read per tab per 5 minutes. */
const RATIO_TTL_MS = 5 * 60_000;
let ratioRead: { at: number; value: Promise<VestingRatio> } | null = null;

/** VESTS → HP for the browser's reads (`get_dynamic_global_properties`). */
export function readVestingRatio(api: HiveApi = hiveApi(), now = Date.now()): Promise<VestingRatio> {
  if (ratioRead && now - ratioRead.at < RATIO_TTL_MS) return ratioRead.value;
  const value = api.call("condenser_api.get_dynamic_global_properties", [], vestingGlobalsSchema).then(vestingRatioOf);
  ratioRead = { at: now, value };
  value.catch(() => {
    if (ratioRead?.value === value) ratioRead = null;
  });
  return value;
}

/** One page of the accounts voting for `witness`, heaviest (own + proxied stake) or newest first. */
export async function readWitnessVoters(
  witness: string,
  sort: WitnessVoterSort,
  cursor: string | null,
  apis: { hafbe?: HafbeApi; hive?: HiveApi } = {},
): Promise<WitnessVotersPage> {
  const page = voterPageOf(cursor);
  const [body, ratio] = await Promise.all([
    (apis.hafbe ?? hafbeApi()).get(
      `/witnesses/${encodeURIComponent(witness)}/voters`,
      { page, "page-size": WITNESS_VOTERS_PAGE_SIZE, sort: HAFBE_VOTER_SORT[sort], direction: "desc" },
      hafbeVotersSchema,
    ),
    readVestingRatio(apis.hive),
  ]);
  return toWitnessVotersPage(body, page, ratio, new Date().toISOString());
}

// ---------------------------------------------------------------------------------------------
// A profile's Governance tab

/** An account's witness votes with each witness's rank and facts, or the proxy its votes follow. */
export interface AccountWitnessVotes {
  proxy: string | null;
  /** By rank (unranked last); empty under a proxy. */
  witnesses: WitnessPage;
}

/** Witnesses read from the explorer at once (at most 30 in all). */
const WITNESS_READS_AT_ONCE = 5;

const headSchema = vestingGlobalsSchema.extend({ head_block_number: z.number().int().positive(), time: z.string() });

/**
 * Whom `account` votes for as witness (`condenser_api.get_accounts`), each witness with its rank and
 * facts from the block explorer (`/witnesses/{name}`, a few at a time), mapped by the same
 * `toWitness` as the list; or the proxy its votes follow. Null when the account does not exist.
 */
export async function readAccountWitnessVotes(account: string, apis: { hafbe?: HafbeApi; hive?: HiveApi } = {}): Promise<AccountWitnessVotes | null> {
  const hive = apis.hive ?? hiveApi();
  const hafbe = apis.hafbe ?? hafbeApi();
  const [row] = await hive.call("condenser_api.get_accounts", [[account]], governanceAccountsSchema);
  if (!row || row.name !== account) return null;
  const asOfNow = new Date().toISOString();
  if (row.proxy) return { proxy: row.proxy, witnesses: { witnesses: [], cursor: null, asOf: asOfNow } };
  if (row.witness_votes.length === 0) return { proxy: null, witnesses: { witnesses: [], cursor: null, asOf: asOfNow } };
  const head = await hive.call("condenser_api.get_dynamic_global_properties", [], headSchema);
  const ratio = vestingRatioOf(head);
  const names = row.witness_votes.slice(0, GOVERNANCE.maxWitnessVotes);
  const found = [];
  for (let at = 0; at < names.length; at += WITNESS_READS_AT_ONCE) {
    const batch = await Promise.all(
      names.slice(at, at + WITNESS_READS_AT_ONCE).map((name) =>
        hafbe.get(`/witnesses/${encodeURIComponent(name)}`, {}, hafbeWitnessSchema).catch((error: unknown) => {
          // A witness that no longer exists is left out; anything else fails the read.
          if (error instanceof HiveApiError && error.kind === "unknown") return null;
          throw error;
        }),
      ),
    );
    found.push(...batch.filter((witness) => witness !== null));
  }
  const witnesses = found
    .map((witness) => toWitness(witnessRowOfHafbe(witness), witness.rank, head.head_block_number, ratio))
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.account.name.localeCompare(b.account.name));
  return { proxy: null, witnesses: { witnesses, cursor: null, asOf: new Date(`${head.time.slice(0, 19)}Z`).toISOString() } };
}

/** Proposal votes read for one account (the chain keeps approvals of ended proposals until they are removed). */
const PROPOSAL_VOTES_LIMIT = 250;

const STATUS_ORDER: Record<Proposal["status"], number> = { active: 0, upcoming: 1, expired: 2 };

/**
 * The proposals `account` supports (`database_api.list_proposal_votes` by voter, every status), each
 * mapped by the same `toProposal` as the list: active first (with funding, from the active list and
 * the treasury, read only when one is active), then upcoming, then ended, newest first within each.
 */
export async function readAccountProposalVotes(account: string, api: HiveApi = hiveApi()): Promise<Proposal[]> {
  const { proposal_votes } = await api.call(
    "database_api.list_proposal_votes",
    { start: [account], limit: PROPOSAL_VOTES_LIMIT, order: "by_voter_proposal", order_direction: "ascending", status: "all" },
    proposalVoteRowsSchema,
  );
  const rows = proposal_votes.filter((vote) => vote.voter === account).map((vote) => vote.proposal);
  if (rows.length === 0) return [];
  const anyActive = rows.some((row) => row.status === "active");
  const [ratio, funding] = await Promise.all([
    readVestingRatio(api),
    anyActive
      ? Promise.all([
          api.call(
            "database_api.list_proposals",
            { start: [], limit: 1_000, order: "by_total_votes", order_direction: "descending", status: "active" },
            z.object({ proposals: z.array(proposalRowSchema) }),
          ),
          api.call("condenser_api.get_accounts", [[GOVERNANCE.treasuryAccount]], treasuryAccountsSchema).catch(() => null),
        ]).then(([active, treasury]) => fundingOfRows(active.proposals, treasury?.[0]?.hbd_balance).byId, () => null)
      : Promise.resolve(null),
  ]);
  return rows
    .map((row) => toProposal(row, ratio, funding))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.id - a.id);
}

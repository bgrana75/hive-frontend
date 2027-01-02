import { localPathOfUrl, routes } from "@/config/routes";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { profileWebsite, toUserRef, type UserRef } from "@/domain/user/user";
import { amountOf, type Amount } from "@/domain/wallet/wallet";

/**
 * Governance: witnesses and the Decentralized Hive Fund's proposals. DTOs, the chain's rules the UI
 * needs (30 witness votes, no witness votes while a proxy is set, who the DHF pays) and the pure
 * maths, shared by the DAL (governance.data.ts) and the browser. Every vote is an active-key
 * operation (governance-operation.ts), sent only through the one wallet dialog.
 */

export const GOVERNANCE = {
  /** HIVE_MAX_ACCOUNT_WITNESS_VOTES: approvals one account may hold. */
  maxWitnessVotes: 30,
  /** Witnesses per page (the first page is the top 100, as Hive front-ends show them). */
  witnessPageSize: 100,
  /**
   * "Your votes": how many pages by votes (the shared cached ones) are walked to find the viewer's
   * witnesses with their rank; any still missing (ranked lower) is read by name, without a rank.
   */
  votedWitnessPages: 5,
  /** Proposals per page of the Expired and All tabs (Active and Upcoming fit on one). */
  proposalPageSize: 50,
  /** The "return proposal": it pays the fund back to itself, so proposals with fewer votes get nothing. */
  returnProposalId: 0,
  /** The DHF's treasury account (formerly steem.dao). */
  treasuryAccount: "hive.fund",
  /**
   * hived pays proposals at most 1% of the treasury's HBD a day (sps_processor: the daily budget is
   * the treasury's HBD balance divided by 100), shared out hourly in order of votes.
   */
  dailyBudgetDivider: BigInt(100),
  /** A witness that switched itself off sets this null key (`HIVE_ADDRESS_PREFIX` + null public key). */
  nullSigningKey: "STM1111111111111111111111111111111114T1Anm",
  /** No block for this long: shown as inactive. */
  inactiveAfterSeconds: 30 * 24 * 3_600,
  /** HIVE_BLOCK_INTERVAL. */
  blockSeconds: 3,
} as const;

/** Cache tags of the public lists (governance.data.ts). */
export const GOVERNANCE_TAGS = { witnesses: "governance:witnesses", proposals: "governance:proposals" } as const;
/** The viewer's own governance state, per account. */
export const governanceViewerTag = (account: string) => `governance:viewer:${account}`;

// ---------------------------------------------------------------------------------------------
// Witnesses

export type WitnessStatus = "active" | "disabled" | "inactive";

/** Where a witness's announcement link goes: our own page for a Hive post, else the site itself. */
export interface AnnouncementLink {
  href: string;
  /** Host and path, for display. */
  label: string;
  /** A page of this site (a Hive post or profile rewritten by `localPathOfUrl`). */
  internal: boolean;
}

export interface Witness {
  /** Its place by votes; null when looked up by name outside the pages read. */
  rank: number | null;
  account: UserRef;
  /** Approval votes in Hive Power (milli-HP), through the one VESTS ↔ HP conversion. */
  votesHp: Amount;
  version: string;
  missedBlocks: number;
  /** Seconds between its last block and the head block at the time of the read; null when it never produced one. */
  lastBlockAgeSeconds: number | null;
  /** Its price feed in milli-HBD per HIVE, and when it was published (ISO); null when it has none. */
  feed: { price: Amount; updatedAt: string } | null;
  status: WitnessStatus;
  announcement: AnnouncementLink | null;
}

export interface WitnessPage {
  witnesses: Witness[];
  /** The next page's cursor, null at the end. */
  cursor: string | null;
  /** When the list was read (ISO): the reference for relative times. */
  asOf: string;
}

/** Disabled (null signing key) first, then inactive (no block for 30 days). */
export function witnessStatus(signingKey: string, lastBlockAgeSeconds: number | null): WitnessStatus {
  if (signingKey === GOVERNANCE.nullSigningKey) return "disabled";
  if (lastBlockAgeSeconds === null || lastBlockAgeSeconds > GOVERNANCE.inactiveAfterSeconds) return "inactive";
  return "active";
}

/** Seconds since a witness's last confirmed block, from block numbers (3 s a block); null for none. */
export function lastBlockAge(lastBlock: number, headBlock: number): number | null {
  if (lastBlock <= 0) return null;
  return Math.max(0, headBlock - lastBlock) * GOVERNANCE.blockSeconds;
}

/** When a witness's last block was made (ISO), from its age at `asOf` (the list's read time); null for none. */
export const lastBlockAt = (asOf: string, ageSeconds: number | null): string | null =>
  ageSeconds === null ? null : new Date(new Date(asOf).getTime() - ageSeconds * 1_000).toISOString();

/**
 * A witness's price feed ("0.250 HBD" per "1.000 HIVE", as integer units) as milli-HBD per HIVE,
 * floored; null when the quote is zero (no feed published).
 */
export function feedPrice(baseMilliHbd: bigint, quoteMilliHive: bigint): Amount | null {
  if (quoteMilliHive <= BigInt(0)) return null;
  return amountOf((baseMilliHbd * BigInt(1_000)) / quoteMilliHive, "HBD");
}

/** A witness's announcement URL as a link: a Hive post becomes our page for it. Null when it is not a web address. */
export function announcementLinkOf(url: string): AnnouncementLink | null {
  const website = profileWebsite(url);
  if (!website) return null;
  const local = localPathOfUrl(new URL(website.href));
  return local ? { href: local, label: website.label, internal: true } : { href: website.href, label: website.label, internal: false };
}

/** "<rank>~<account>": the last witness of a page, which the next page starts after. */
export const witnessCursor = (rank: number, account: string) => `${rank}~${account}`;

export function parseWitnessCursor(cursor: string): { rank: number; account: string } | null {
  const match = /^(\d{1,5})~([a-z0-9.-]{3,16})$/.exec(cursor);
  if (!match || !isAccountName(match[2])) return null;
  return { rank: Number(match[1]), account: match[2] };
}

/** The witness list's filter: every witness, or only those the viewer votes for ("Your votes"). */
export const WITNESS_FILTERS = ["all", "voted"] as const;
export type WitnessFilter = (typeof WITNESS_FILTERS)[number];

/** A witness as the list shows it: with the read time of the page it came from (for relative times). */
export interface WitnessListRow {
  witness: Witness;
  asOf: string;
}

/** The rows of some pages, in order. */
export const witnessRowsOf = (pages: readonly WitnessPage[]): WitnessListRow[] => pages.flatMap((page) => page.witnesses.map((witness) => ({ witness, asOf: page.asOf })));

/** The voted witnesses not among `rows` (to be read): in the votes' own order. */
export function missingVotedWitnesses(rows: readonly WitnessListRow[], votes: readonly string[]): string[] {
  const shown = new Set(rows.map(({ witness }) => witness.account.name));
  return votes.filter((name) => !shown.has(name));
}

/**
 * "Your votes": the rows of the witnesses in `votes`, each once (the first row found wins, so the
 * list's own rows come before the extra ones), by rank, the unranked last by name. A witness voted
 * for but not found in any row is left out (it is being read, or could not be).
 */
export function votedWitnessRows(rows: readonly WitnessListRow[], votes: readonly string[]): WitnessListRow[] {
  const wanted = new Set(votes);
  const byName = new Map<string, WitnessListRow>();
  for (const row of rows) {
    const name = row.witness.account.name;
    if (wanted.has(name) && !byName.has(name)) byName.set(name, row);
  }
  return [...byName.values()].sort((a, b) => {
    const ra = a.witness.rank;
    const rb = b.witness.rank;
    if (ra !== null && rb !== null) return ra - rb;
    if (ra !== null) return -1;
    if (rb !== null) return 1;
    return a.witness.account.name.localeCompare(b.witness.account.name);
  });
}

// ---------------------------------------------------------------------------------------------
// Proposals

export const PROPOSAL_TABS = ["active", "upcoming", "expired", "all"] as const;
export type ProposalTab = (typeof PROPOSAL_TABS)[number];
export const parseProposalTab = (value: unknown): ProposalTab =>
  typeof value === "string" && (PROPOSAL_TABS as readonly string[]).includes(value) ? (value as ProposalTab) : "active";

/** `database_api.list_proposals`' status filter for a tab ("inactive" is the chain's word for not started yet). */
export const CHAIN_PROPOSAL_STATUS: Record<ProposalTab, "active" | "inactive" | "expired" | "all"> = {
  active: "active",
  upcoming: "inactive",
  expired: "expired",
  all: "all",
};

export type ProposalStatus = "active" | "upcoming" | "expired";
/** The chain's proposal status as ours. */
export const proposalStatusOf = (status: string): ProposalStatus => (status === "active" ? "active" : status === "inactive" ? "upcoming" : "expired");

/** Funded in full, in part (the day's budget runs out at it), or not at all (below the return proposal, or no budget left). */
export type Funding = "funded" | "partial" | "unfunded";

export interface Proposal {
  id: number;
  /** The proposal's subject (user content: shown as text). */
  title: string;
  /** Its post on this site. */
  postUrl: string;
  creator: UserRef;
  receiver: UserRef;
  dailyPay: Amount;
  /** What it asks for in all: the daily pay over its whole period. */
  totalPay: Amount;
  start: string;
  end: string;
  votesHp: Amount;
  status: ProposalStatus;
  /** The return proposal: the funding line. */
  isReturn: boolean;
  /** Active proposals only (the others are not paid now); null otherwise. */
  funding: Funding | null;
}

export interface ProposalPage {
  proposals: Proposal[];
  cursor: string | null;
  asOf: string;
}

/** What the DHF pays out now: the return proposal's votes and the day's budget. */
export interface FundingFacts {
  /** The funding line in HP; null when the return proposal could not be read. */
  thresholdHp: Amount | null;
  /** 1% of the treasury's HBD (milli-HBD a day); null when the treasury could not be read. */
  dailyBudget: Amount | null;
}

const SECONDS_PER_DAY = BigInt(86_400);

/** The daily pay over the proposal's period (hived pays it hourly between start and end), floored to milli-HBD. */
export function totalPayOf(dailyPayUnits: bigint, start: Date, end: Date): bigint {
  const seconds = BigInt(Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1_000)));
  return (dailyPayUnits * seconds) / SECONDS_PER_DAY;
}

/** The daily budget in milli-HBD from the treasury's HBD balance. */
export const dailyBudgetOf = (treasuryMilliHbd: bigint): bigint => treasuryMilliHbd / GOVERNANCE.dailyBudgetDivider;

export interface FundingInput {
  id: number;
  dailyPayUnits: bigint;
  /** Total votes (micro-VESTS; any unit works as long as all share it). */
  votes: bigint;
}

/**
 * Which ACTIVE proposals the DHF pays, as hived does it: in order of votes (ties by id), each takes
 * its daily pay from what is left of the day's budget; the return proposal pays the fund itself and
 * asks for more than any budget, so everything below it gets nothing. A proposal the budget only
 * partly covers is `partial`. Without a known budget, the line alone decides (`funded` above it).
 */
export function fundingOf(active: readonly FundingInput[], returnProposalId: number, dailyBudgetUnits: bigint | null): Map<number, Funding> {
  const ordered = [...active].sort((a, b) => (a.votes === b.votes ? a.id - b.id : a.votes > b.votes ? -1 : 1));
  const result = new Map<number, Funding>();
  let left = dailyBudgetUnits;
  let belowLine = false;
  for (const proposal of ordered) {
    if (proposal.id === returnProposalId) {
      belowLine = true;
      result.set(proposal.id, "unfunded");
      continue;
    }
    if (belowLine) {
      result.set(proposal.id, "unfunded");
      continue;
    }
    if (left === null) {
      result.set(proposal.id, "funded");
    } else if (left >= proposal.dailyPayUnits) {
      result.set(proposal.id, "funded");
      left -= proposal.dailyPayUnits;
    } else if (left > BigInt(0)) {
      result.set(proposal.id, "partial");
      left = BigInt(0);
    } else {
      result.set(proposal.id, "unfunded");
    }
  }
  return result;
}

/**
 * Whether support for a proposal can still be given or removed from the UI: active and upcoming ones
 * (the DHF can still pay them); an ended one shows the viewer's support, if any, without a control.
 */
export const canVoteProposal = (proposal: Pick<Proposal, "status">): boolean => proposal.status !== "expired";

/** A profile's supported proposals in two groups: current (active, then upcoming) and past (ended). */
export interface ProposalGroups {
  /** Active first, then upcoming; newest (highest id) first within each. The return proposal stays here. */
  current: Proposal[];
  /** Ended, the latest end first. */
  past: Proposal[];
}

export function groupProposals(proposals: readonly Proposal[]): ProposalGroups {
  const current = proposals.filter(canVoteProposal).sort((a, b) => (a.status === b.status ? b.id - a.id : a.status === "active" ? -1 : 1));
  const past = proposals.filter((proposal) => !canVoteProposal(proposal)).sort((a, b) => b.end.localeCompare(a.end) || b.id - a.id);
  return { current, past };
}

/** "<votes>~<id>": the last proposal of a page (`list_proposals` by_total_votes starts at that key). */
export const proposalCursor = (votes: string, id: number) => `${votes}~${id}`;

export function parseProposalCursor(cursor: string): { votes: string; id: number } | null {
  const match = /^(\d{1,30})~(\d{1,10})$/.exec(cursor);
  return match ? { votes: match[1], id: Number(match[2]) } : null;
}

/** Shared by the mapper: a proposal's people as user references. */
export const proposalPeople = (creator: string, receiver: string) => ({ creator: toUserRef(creator), receiver: toUserRef(receiver) });

/** A proposal's post on this site (its permlink under its creator). */
export const proposalPostUrl = (creator: string, permlink: string) => routes.post(creator, permlink);

// ---------------------------------------------------------------------------------------------
// The viewer

/** The viewer's own governance state: whom they vote for, their proxy, their proposal votes. */
export interface ViewerGovernance {
  account: string;
  /** Witnesses they approve, A to Z (the chain's order). */
  witnessVotes: string[];
  /** Their witness proxy, or null. */
  proxy: string | null;
  /** Proposal ids they approve. */
  proposalVotes: number[];
}

/** Why a witness vote cannot be sent now, or null when it can. */
export type WitnessVoteBlock = "proxy" | "limit";

/**
 * Whether the viewer may change their vote for `witness` (the chain's rules: no witness votes while a
 * proxy is set; at most 30 approvals, removing one is always allowed).
 */
export function witnessVoteBlock(viewer: ViewerGovernance, witness: string): WitnessVoteBlock | null {
  if (viewer.proxy) return "proxy";
  const voted = viewer.witnessVotes.includes(witness);
  if (!voted && viewer.witnessVotes.length >= GOVERNANCE.maxWitnessVotes) return "limit";
  return null;
}

export const witnessVotesLeft = (viewer: ViewerGovernance) => Math.max(0, GOVERNANCE.maxWitnessVotes - viewer.witnessVotes.length);

/** The state after a witness vote was sent (optimistic, until the chain is read again). */
export function withWitnessVote(viewer: ViewerGovernance, witness: string, approve: boolean): ViewerGovernance {
  const others = viewer.witnessVotes.filter((name) => name !== witness);
  return { ...viewer, witnessVotes: approve ? [...others, witness].sort() : others };
}

/**
 * The state after the proxy changed. Setting one clears the account's own witness votes (hived's
 * account_witness_proxy evaluator does); clearing it leaves none until the viewer votes again.
 */
export function withProxy(viewer: ViewerGovernance, proxy: string | null): ViewerGovernance {
  return { ...viewer, proxy, witnessVotes: proxy ? [] : viewer.witnessVotes };
}

export function withProposalVote(viewer: ViewerGovernance, id: number, approve: boolean): ViewerGovernance {
  const others = viewer.proposalVotes.filter((voted) => voted !== id);
  return { ...viewer, proposalVotes: approve ? [...others, id].sort((a, b) => a - b) : others };
}

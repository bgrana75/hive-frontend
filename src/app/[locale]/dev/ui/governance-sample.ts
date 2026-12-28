import { assetSchema, unitsOf } from "@/domain/asset/asset";
import proposalsFixture from "@/domain/governance/fixtures/proposals.json";
import witnessesFixture from "@/domain/governance/fixtures/witnesses.json";
import { fundingOf, GOVERNANCE, type FundingFacts, type ProposalPage, type WitnessPage } from "@/domain/governance/governance";
import { proposalRowSchema, toProposal, toWitness, witnessRowSchema } from "@/domain/governance/governance.data";
import { amountOf } from "@/domain/wallet/wallet";

/**
 * Governance samples for /dev/ui, built by the real mappers from the trimmed api.hive.blog answers
 * the tests use (2026-12-28): three witnesses (one disabled) and the votable proposals with the
 * return proposal among them.
 */
const RATIO = {
  fundUnits: assetSchema.parse(witnessesFixture.total_vesting_fund_hive).units,
  sharesUnits: assetSchema.parse(witnessesFixture.total_vesting_shares).units,
};
const AS_OF = "2026-12-28T16:06:12.000Z";
const TREASURY = BigInt(23_236_824_483);

export function sampleWitnessPage(): WitnessPage {
  return {
    witnesses: witnessesFixture.witnesses.map((row, index) => toWitness(witnessRowSchema.parse(row), index + 1, witnessesFixture.head_block_number, RATIO)),
    cursor: null,
    asOf: AS_OF,
  };
}

export function sampleProposalPage(): ProposalPage {
  const rows = proposalsFixture.proposals.map((row) => proposalRowSchema.parse(row));
  const funding = fundingOf(
    rows.filter((row) => row.status === "active").map((row) => ({ id: row.id, dailyPayUnits: unitsOf(row.daily_pay), votes: BigInt(row.total_votes) })),
    GOVERNANCE.returnProposalId,
    TREASURY / GOVERNANCE.dailyBudgetDivider,
  );
  return { proposals: rows.slice(0, 9).map((row) => toProposal(row, RATIO, funding)), cursor: null, asOf: AS_OF };
}

export const SAMPLE_FUNDING: FundingFacts = {
  thresholdHp: amountOf(BigInt(42_664_029_088), "HP"),
  dailyBudget: amountOf(TREASURY / GOVERNANCE.dailyBudgetDivider, "HBD"),
};

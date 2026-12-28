import { REVIEW_VALUES, type Review } from "@/domain/wallet/wallet-review";
import type { GovernanceOperation } from "@/lib/hive-operations";

/**
 * The review step of a governance vote, read from the operation that will be signed (as money
 * actions are, wallet-review.ts), so the user confirms exactly what their wallet is asked to send.
 * `proposalTitle`: the proposal's subject, shown beside its id (the operation carries only the id).
 */
export function governanceReviewOf(operation: GovernanceOperation, context: { proposalTitle?: string } = {}): Review {
  const [name, op] = operation;
  switch (name) {
    case "account_witness_vote":
      return {
        action: op.approve ? "witness-vote" : "witness-unvote",
        rows: [
          { label: "account", value: `@${op.account}` },
          { label: "witness", value: `@${op.witness}` },
        ],
        notes: [op.approve ? "witness-vote" : "witness-unvote", "active-key"],
        values: REVIEW_VALUES,
      };
    case "account_witness_proxy":
      return op.proxy === ""
        ? {
            action: "witness-proxy-clear",
            rows: [{ label: "account", value: `@${op.account}` }],
            notes: ["proxy-clear", "active-key"],
            values: REVIEW_VALUES,
          }
        : {
            action: "witness-proxy",
            rows: [
              { label: "account", value: `@${op.account}` },
              { label: "proxy", value: `@${op.proxy}` },
            ],
            notes: ["proxy-set", "active-key"],
            values: REVIEW_VALUES,
          };
    case "update_proposal_votes":
      return {
        action: op.approve ? "proposal-vote" : "proposal-unvote",
        rows: [
          { label: "account", value: `@${op.voter}` },
          ...op.proposal_ids.map((id) => ({ label: "proposal" as const, value: context.proposalTitle ? `#${id} ${context.proposalTitle}` : `#${id}` })),
        ],
        notes: [op.approve ? "proposal-vote" : "proposal-unvote", "active-key"],
        values: REVIEW_VALUES,
      };
  }
}

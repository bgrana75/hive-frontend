import type { AccountWitnessProxyOperation, AccountWitnessVoteOperation, UpdateProposalVotesOperation } from "@/lib/hive-operations";

/**
 * The governance operations: the ONE builder of each (exact chain JSON). They need the ACTIVE key,
 * so they are sent only from the one wallet dialog (`WalletActionsProvider`, `broadcastWithActiveKey`)
 * after a review read from the operation itself (governance-review.ts). They are never server-signed:
 * not in `SIGNING_BUILDERS`, not in the signer's allow-list (docs/AUTH.md §9 "Governance votes").
 * The proxy field reuses the wallet's recipient check (`checkRecipient`, wallet-operation.ts).
 */

/** Approve `witness`, or with `approve: false` remove the vote. */
export function witnessVoteOperation(account: string, witness: string, approve: boolean): AccountWitnessVoteOperation {
  return ["account_witness_vote", { account, witness, approve }];
}

/** Let `proxy` vote for witnesses for the account; `null` clears the proxy (the chain's empty name). */
export function witnessProxyOperation(account: string, proxy: string | null): AccountWitnessProxyOperation {
  return ["account_witness_proxy", { account, proxy: proxy ?? "" }];
}

/** Approve proposal `id`, or with `approve: false` remove the vote. One proposal per operation, as the rows send it. */
export function proposalVoteOperation(voter: string, id: number, approve: boolean): UpdateProposalVotesOperation {
  return ["update_proposal_votes", { voter, proposal_ids: [id], approve, extensions: [] }];
}

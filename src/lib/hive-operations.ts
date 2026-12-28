/**
 * The Hive operations the app sends, as the chain's `[name, body]` pairs. Pure and shared: the
 * browser gateway (src/chain) broadcasts them from the user's wallet, the server signer builds the
 * same shapes for users who granted the app account posting authority. Each entity builds its own
 * operations with these helpers and types (like.ts, vote.ts, comment-operation.ts, follow.ts,
 * community.ts, app-authority.ts …).
 */

export type CustomJsonOperation = [
  "custom_json",
  { required_auths: string[]; required_posting_auths: string[]; id: string; json: string },
];

/** A custom_json operation as an indexer reads it (HafSQL's view or a block): likes and reblogs are parsed from it. */
export interface RawCustomJsonOperation {
  /** Operation id, chain order (block, then position). Exceeds JS safe integers: text. */
  id: string;
  timestamp: Date;
  requiredPostingAuths: unknown;
  json: string;
}

/** An authority as the chain stores it: entries sorted, weights integers. */
export interface AuthorityJson {
  weight_threshold: number;
  account_auths: [account: string, weight: number][];
  key_auths: [key: string, weight: number][];
}

/**
 * `account_update2` changing ONLY the posting authority: no owner, active or memo key fields, and
 * empty metadata strings, which the chain treats as "leave unchanged" (hived's
 * account_update2_evaluator only writes metadata that is non-empty and a memo key that is given).
 */
export type PostingAuthorityUpdateOperation = [
  "account_update2",
  { account: string; posting: AuthorityJson; json_metadata: ""; posting_json_metadata: ""; extensions: [] },
];

/**
 * `create_claimed_account` (hived hive_operations.hpp, fields in FC_REFLECT order): the creator
 * spends one of its claimed account creation tokens; needs the creator's ACTIVE authority. The
 * app builds exactly one shape of it (docs/AUTH.md §10).
 */
export type CreateClaimedAccountOperation = [
  "create_claimed_account",
  {
    creator: string;
    new_account_name: string;
    owner: AuthorityJson;
    active: AuthorityJson;
    posting: AuthorityJson;
    memo_key: string;
    json_metadata: "";
    extensions: [];
  },
];

/**
 * Longest `posting_json_metadata` the app writes or the server signs, in UTF-8 bytes. Profiles are
 * small (in a sample of 914 accounts, 2026-12-23: median 355 B, 99th percentile 1.8 KB, largest
 * 6.8 KB; some apps keep token lists there), and an update must keep every key it does not edit, so
 * the cap sits well above real data while keeping the transaction far under the chain's 64 KiB.
 */
export const MAX_POSTING_JSON_METADATA_BYTES = 16_384;

/**
 * `account_update2` changing ONLY the profile (`posting_json_metadata`), which posting authority may
 * sign: no owner, active, posting or memo key fields, `json_metadata` empty (the chain leaves it
 * unchanged), no extensions. Built by `profileUpdateOperation` (src/domain/user/profile-edit.ts).
 */
export type ProfileUpdateOperation = [
  "account_update2",
  { account: string; json_metadata: ""; posting_json_metadata: string; extensions: [] },
];

/** A Hive vote: weight in basis points, -10000 (full downvote) to 10000 (full upvote); 0 removes the vote. */
export type VoteOperation = ["vote", { voter: string; author: string; permlink: string; weight: number }];

/**
 * A Hive comment: a root post (empty `parent_author`, `parent_permlink` = category), a reply, or an
 * edit of either (same author and permlink again). `json_metadata` is a JSON text.
 */
export type CommentOperation = [
  "comment",
  {
    parent_author: string;
    parent_permlink: string;
    author: string;
    permlink: string;
    title: string;
    body: string;
    json_metadata: string;
  },
];

/**
 * A comment's payout options, sent in the same transaction right after its `comment`. The app writes
 * it only for a post carrying a 3Speak upload (the mandatory reward split, src/domain/media/video-upload.ts).
 */
export type CommentOptionsOperation = [
  "comment_options",
  {
    author: string;
    permlink: string;
    max_accepted_payout: string;
    percent_hbd: number;
    allow_votes: boolean;
    allow_curation_rewards: boolean;
    extensions: [0, { beneficiaries: { account: string; weight: number }[] }][];
  },
];

/** Deletes a comment (the chain allows it only without replies and net positive votes, before payout). */
export type DeleteCommentOperation = ["delete_comment", { author: string; permlink: string }];
/** Moves the account's own unclaimed rewards into its balances (posting authority suffices). */
export type ClaimRewardBalanceOperation = ["claim_reward_balance", { account: string; reward_hive: string; reward_hbd: string; reward_vests: string }];

/** Money operations (src/domain/wallet/wallet-operation.ts builds them). Amounts are asset texts: "1.000 HIVE", "0.000001 VESTS". */
export type TransferOperation = ["transfer", { from: string; to: string; amount: string; memo: string }];
/** Power up: HIVE → Hive Power of `to`. */
export type TransferToVestingOperation = ["transfer_to_vesting", { from: string; to: string; amount: string }];
/** Start (or, with 0 VESTS, cancel) a power-down. */
export type WithdrawVestingOperation = ["withdraw_vesting", { account: string; vesting_shares: string }];
/** Set the delegation to `delegatee` to exactly `vesting_shares` (0 removes it). */
export type DelegateVestingSharesOperation = ["delegate_vesting_shares", { delegator: string; delegatee: string; vesting_shares: string }];
export type TransferToSavingsOperation = ["transfer_to_savings", { from: string; to: string; amount: string; memo: string }];
export type TransferFromSavingsOperation = ["transfer_from_savings", { from: string; request_id: number; to: string; amount: string; memo: string }];
export type CancelTransferFromSavingsOperation = ["cancel_transfer_from_savings", { from: string; request_id: number }];

export type MoneyOperation =
  | TransferOperation
  | TransferToVestingOperation
  | WithdrawVestingOperation
  | DelegateVestingSharesOperation
  | TransferToSavingsOperation
  | TransferFromSavingsOperation
  | CancelTransferFromSavingsOperation;

/**
 * Governance operations (src/domain/governance/governance-operation.ts builds them). All three need
 * the ACTIVE key: signed only in the user's own wallet, never by the server.
 */
/** Approve (or, with `approve: false`, remove) a vote for a witness. At most 30 per account, none while a proxy is set. */
export type AccountWitnessVoteOperation = ["account_witness_vote", { account: string; witness: string; approve: boolean }];
/** Let `proxy` vote for witnesses on the account's behalf; `""` clears the proxy. */
export type AccountWitnessProxyOperation = ["account_witness_proxy", { account: string; proxy: string }];
/** Approve (or remove) the voter's vote on DHF proposals, by id. */
export type UpdateProposalVotesOperation = [
  "update_proposal_votes",
  { voter: string; proposal_ids: number[]; approve: boolean; extensions: [] },
];

export type GovernanceOperation = AccountWitnessVoteOperation | AccountWitnessProxyOperation | UpdateProposalVotesOperation;

/** Every operation the one active-key dialog sends: money and governance (`WalletActionsProvider`). */
export type ActiveKeyDialogOperation = MoneyOperation | GovernanceOperation;

/** Operations signed with the posting key (in the wallet, or by the server signer). */
export type PostingOperation =
  | CustomJsonOperation
  | VoteOperation
  | CommentOperation
  | CommentOptionsOperation
  | DeleteCommentOperation
  | ClaimRewardBalanceOperation
  | ProfileUpdateOperation;
/** Operations that need the active key: always signed in the user's own wallet, never by the server. */
export type ActiveOperation = PostingAuthorityUpdateOperation | ActiveKeyDialogOperation;

/** A posting-authority custom_json for one account. */
export function postingCustomJson(account: string, id: string, json: string): CustomJsonOperation {
  return ["custom_json", { required_auths: [], required_posting_auths: [account], id, json }];
}

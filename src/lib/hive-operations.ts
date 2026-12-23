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

/** Operations signed with the posting key (in the wallet, or by the server signer). */
export type PostingOperation = CustomJsonOperation | VoteOperation | CommentOperation | DeleteCommentOperation | ClaimRewardBalanceOperation;
/** Operations that need the active key: always signed in the user's own wallet, never by the server. */
export type ActiveOperation = PostingAuthorityUpdateOperation | MoneyOperation;

/** A posting-authority custom_json for one account. */
export function postingCustomJson(account: string, id: string, json: string): CustomJsonOperation {
  return ["custom_json", { required_auths: [], required_posting_auths: [account], id, json }];
}

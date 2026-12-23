/**
 * Recognising the chain's refusals by their message, the same for a wallet's error and a node's
 * JSON-RPC error. Pure; the one place these patterns live (src/chain/errors.ts and the server
 * signer both use it).
 */

/**
 * "Not enough Resource Credits", as nodes word it ("Account: alice has 12 RC, needs 345 RC. Please
 * wait to transact, or power up HIVE.", "RC mana", "rc_plugin" …).
 */
export function isResourceCreditError(message: string): boolean {
  return /\bhas \d+ RC\b|\bneeds? \d+ RC\b|\bRC mana\b|rc_plugin|resource credits?|not enough rc\b/i.test(message);
}

/** The signature does not satisfy the account's authority ("Missing Posting Authority alice"). */
export function isMissingAuthorityError(message: string): boolean {
  return /missing (required )?(posting|active|owner) authority/i.test(message);
}

/**
 * Not enough money for the operation ("Account does not have sufficient funds for transfer.",
 * "Account does not have sufficient Hive Power for withdraw.", "insufficient balance" …).
 */
export function isInsufficientFundsError(message: string): boolean {
  return /does not have sufficient|insufficient (funds|balance)|not enough (funds|balance)/i.test(message);
}

/** The node already has this exact transaction (a retry after a timeout): it was accepted. */
export function isDuplicateTransactionError(message: string): boolean {
  return /duplicate transaction check failed/i.test(message);
}

/**
 * Chain rules a posting action can break, each with its own message (src/chain/errors.ts):
 * - `post-interval`: a new root post within 5 minutes of the last one (HIVE_MIN_ROOT_COMMENT_INTERVAL,
 *   "You may only post once every 5 minutes.");
 * - `too-soon`: the account acted too recently (hived: one comment every 3 seconds, one vote every
 *   3 seconds, one edit per block);
 * - `permlink-taken`: the author already has a comment with this permlink under another parent, so
 *   the chain read it as an edit that moves it ("The parent of a comment cannot change.");
 * - `vote-unchanged`: the same vote again ("You have already voted in a similar way");
 * - `vote-changes-exhausted`: a vote on one post can be changed only a few times;
 * - `payout-lockout`: no upvote increase in the last 12 hours before payout;
 * - `cannot-delete`: a comment with replies, net positive votes, or already paid out.
 */
export type ChainRule =
  | "post-interval"
  | "too-soon"
  | "permlink-taken"
  | "vote-unchanged"
  | "vote-changes-exhausted"
  | "payout-lockout"
  | "cannot-delete";

/** In order: the first match wins (a root post's interval before the generic "too soon"). */
const CHAIN_RULES: readonly [ChainRule, RegExp][] = [
  ["post-interval", /(only )?post once every \d+ minutes?|HIVE_MIN_ROOT_COMMENT_INTERVAL/i],
  ["too-soon", /once every \d+ (seconds?|minutes?)|only (one|1) (comment|edit|vote)|too (soon|frequent)|HIVE_MIN_(REPLY|ROOT_COMMENT|VOTE)_INTERVAL/i],
  ["vote-unchanged", /voted in a similar way/i],
  ["vote-changes-exhausted", /voter has used the maximum number of vote changes|maximum number of vote changes/i],
  ["payout-lockout", /cannot increase payout within last twelve hours|last twelve hours before payout/i],
  ["cannot-delete", /cannot delete (a )?comment/i],
  ["permlink-taken", /(parent|permlink) of a comment cannot change/i],
];

/** Which chain rule a refusal message names, or null for anything else. */
export function chainRuleOf(message: string): ChainRule | null {
  return CHAIN_RULES.find(([, pattern]) => pattern.test(message))?.[0] ?? null;
}

const RULE_NAMES: ReadonlySet<string> = new Set(CHAIN_RULES.map(([rule]) => rule));

/** Whether a code (e.g. a Server Action's error) is one of the chain rules. */
export const isChainRule = (code: string): code is ChainRule => RULE_NAMES.has(code);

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

/** The node already has this exact transaction (a retry after a timeout): it was accepted. */
export function isDuplicateTransactionError(message: string): boolean {
  return /duplicate transaction check failed/i.test(message);
}

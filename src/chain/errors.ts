import { chainRuleOf, isChainRule, isInsufficientFundsError, isMissingAuthorityError, isResourceCreditError } from "@/lib/hive-errors";

/**
 * The chain gateway's error codes: one small, stable list the UI maps to messages, whatever the
 * wallet. Pure.
 */
export const CHAIN_ERRORS = [
  /** The wallet extension or device is not available in this browser. */
  "not-installed",
  /** The user declined or closed the wallet prompt. */
  "cancelled",
  /** No answer from the wallet in time (HiveAuth request expired, prompt left open). */
  "timeout",
  /** The wallet is logged in to another account than the session, or the device holds no key for it. */
  "wrong-account",
  /** The wallet is not connected in this browser (e.g. after clearing site data): log in again. */
  "not-connected",
  /** The wallet cannot do this (e.g. a provider without message signing). */
  "unsupported",
  /** The account has run out of Resource Credits: it must wait (they recharge) or power up. */
  "rc-exhausted",
  /** The balance is too small for the operation (a transfer, power down, delegation). */
  "insufficient-funds",
  /** The wallet signed without the key the operation needs (e.g. no active key in the wallet for a transfer). */
  "missing-authority",
  /** Server signing: the app account is not (or no longer) in the account's posting authority. */
  "authority-missing",
  /** Server signing is not available right now (switched off, not configured, or the account is not linked). */
  "server-signing-off",
  /** Too many actions in a short time (server signing limits). */
  "rate-limited",
  /** Chain rules (src/lib/hive-errors.ts `ChainRule`): a new post within 5 minutes of the last one. */
  "post-interval",
  /** Acted too recently (3 s between comments or votes). */
  "too-soon",
  /** The author already has a comment with this permlink elsewhere. */
  "permlink-taken",
  /** The same vote again. */
  "vote-unchanged",
  /** A vote on one post can be changed only a few times. */
  "vote-changes-exhausted",
  /** No upvote increase in the last 12 hours before payout. */
  "payout-lockout",
  /** The comment has replies or net positive votes, or was paid out. */
  "cannot-delete",
  /** Anything else: the wallet or the chain refused, or the network failed. */
  "failed",
] as const;
export type ChainErrorCode = (typeof CHAIN_ERRORS)[number];

export type ChainResult<T> = { ok: true; value: T } | { ok: false; error: ChainErrorCode };

/**
 * Maps an Aioha failure ({ errorCode, error }) to our code. Aioha's codes: 4001 user rejected,
 * 4002 request expired, 4200/4201 unsupported or unregistered, 4900 not logged in, 5001 extension
 * missing, 5900 device connection failed, 5901 account not on the device. Keychain's login does
 * not set a code, so its message is checked too ("Request was canceled by the user.").
 */
export function chainErrorFrom(failure: { errorCode?: number; error?: string }): ChainErrorCode {
  const { errorCode, error = "" } = failure;
  if (isResourceCreditError(error)) return "rc-exhausted";
  if (isInsufficientFundsError(error)) return "insufficient-funds";
  if (isMissingAuthorityError(error) || /(missing|no|without) (the )?(active|posting) key/i.test(error)) return "missing-authority";
  const rule = chainRuleOf(error);
  if (rule) return rule;
  if (errorCode === 4001 || /cancel|reject|declin|denied/i.test(error)) return "cancelled";
  if (errorCode === 4002 || /expired|timed? ?out/i.test(error)) return "timeout";
  if (errorCode === 5001 || errorCode === 5900 || /not installed/i.test(error)) return "not-installed";
  if (errorCode === 5901) return "wrong-account";
  if (errorCode === 4900) return "not-connected";
  if (errorCode === 4200 || errorCode === 4201) return "unsupported";
  return "failed";
}

/** A server signing refusal (a Server Action's error code) as a gateway error the UI already maps. */
export function chainErrorFromServer(code: string): ChainErrorCode {
  if (code === "rc-exhausted" || code === "authority-missing" || code === "rate-limited") return code;
  if (isChainRule(code)) return code;
  if (code === "server-signing-off" || code === "not-linked" || code === "not-logged-in") return "server-signing-off";
  return "failed";
}

/** Server refusals after which the user's own wallet is tried, if it is connected to the account. */
export const SERVER_FALLBACK_ERRORS: ReadonlySet<ChainErrorCode> = new Set(["authority-missing", "server-signing-off"]);

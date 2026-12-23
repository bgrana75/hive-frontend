import type { PostingAuthority } from "@/domain/session/challenge";
import type { AuthorityJson, PostingAuthorityUpdateOperation } from "@/lib/hive-operations";

/**
 * The app account's posting authority over a user's account (docs/AUTH.md §4, §9): whether it is
 * granted, and the ONE builder of the operation that grants or revokes it. Pure; runs in the
 * browser (the user's wallet signs it with the ACTIVE key) and on the server (tests, status).
 *
 * A wrong authority update can lock a user out of their account, so the builder:
 * - sends `account_update2` with ONLY `posting` set: no owner, no active, no memo key, empty
 *   metadata strings (the chain leaves every omitted or empty field unchanged);
 * - copies the posting authority it was given exactly (threshold, every key with its weight and
 *   order, every other account authority), changing only the app account's entry;
 * - keeps `account_auths` sorted by name (the chain stores them sorted, and a transaction whose
 *   entries are out of order serialises differently from what the node checks the signature on);
 * - sends nothing when there is nothing to change, and refuses changes the chain would reject or
 *   that would leave the posting authority unable to sign.
 */

/** Hive's limit on keys plus accounts in one authority (HIVE_MAX_AUTHORITY_MEMBERSHIP). */
export const MAX_AUTHORITY_MEMBERSHIP = 40;
/** Authority weights are 16-bit on chain. */
export const MAX_AUTHORITY_WEIGHT = 0xffff;

export type AuthorityChange = "grant" | "revoke";

export type AuthorityRefusal =
  /** Adding one more entry would exceed the chain's membership limit. */
  | "too-many-entries"
  /** The threshold does not fit a single 16-bit weight. */
  | "threshold-too-high"
  /** Without the app account, the remaining keys and accounts could not reach the threshold. */
  | "would-lock-account"
  /** A threshold of 0 or below, or an authority the chain would never return. */
  | "invalid-authority";

export type AuthorityPlan =
  | { kind: "unchanged" }
  | { kind: "update"; operation: PostingAuthorityUpdateOperation }
  | { kind: "refused"; reason: AuthorityRefusal };

/** Whether `app` alone can sign for the account at posting level (its weight meets the threshold). */
export function hasAppAuthority(authority: PostingAuthority, app: string): boolean {
  return authority.accountAuths.some(([name, weight]) => name === app && weight >= authority.weightThreshold);
}

/** Byte order of account names, the order the chain stores account authorities in. */
const byName = ([a]: readonly [string, number], [b]: readonly [string, number]) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * What to send to grant or revoke `app`'s posting authority over `account`, given the account's
 * CURRENT posting authority (read from the chain just before). Idempotent: a grant when the app
 * already signs alone, or a revoke when it is not listed, is `unchanged`.
 */
export function planAuthorityChange(account: string, authority: PostingAuthority, app: string, change: AuthorityChange): AuthorityPlan {
  const threshold = authority.weightThreshold;
  if (!Number.isInteger(threshold) || threshold <= 0) return { kind: "refused", reason: "invalid-authority" };
  const others = authority.accountAuths.filter(([name]) => name !== app);
  const listed = others.length !== authority.accountAuths.length;

  if (change === "grant") {
    if (hasAppAuthority(authority, app)) return { kind: "unchanged" };
    if (threshold > MAX_AUTHORITY_WEIGHT) return { kind: "refused", reason: "threshold-too-high" };
    if (!listed && authority.keyAuths.length + authority.accountAuths.length + 1 > MAX_AUTHORITY_MEMBERSHIP) {
      return { kind: "refused", reason: "too-many-entries" };
    }
    return update(account, authority, [...others, [app, threshold]]);
  }

  if (!listed) return { kind: "unchanged" };
  const remaining = [...others, ...authority.keyAuths].reduce((sum, [, weight]) => sum + weight, 0);
  if (remaining < threshold) return { kind: "refused", reason: "would-lock-account" };
  return update(account, authority, others);
}

function update(account: string, authority: PostingAuthority, accountAuths: readonly (readonly [string, number])[]): AuthorityPlan {
  const posting: AuthorityJson = {
    weight_threshold: authority.weightThreshold,
    account_auths: [...accountAuths].sort(byName).map(([name, weight]) => [name, weight]),
    key_auths: authority.keyAuths.map(([key, weight]) => [key, weight]),
  };
  return {
    kind: "update",
    operation: ["account_update2", { account, posting, json_metadata: "", posting_json_metadata: "", extensions: [] }],
  };
}

/** Whether a signing session may use the server signer: the app account's status on an account. */
export type AppAuthorityStatus = "granted" | "missing";
/** What the UI knows about it: "unknown" when no Hive node answered (Remove is still offered). */
export type AuthorityState = AppAuthorityStatus | "unknown";

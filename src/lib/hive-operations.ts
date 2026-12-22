/**
 * The Hive operations the app sends, as the chain's `[name, body]` pairs. Pure and shared: the
 * browser gateway (src/chain) broadcasts them from the user's wallet, the server signer builds the
 * same shapes for users who granted the app account posting authority. Each entity builds its own
 * operations with these helpers (like.ts, app-authority.ts …).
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

/** Operations signed with the posting key (in the wallet, or by the server signer). */
export type PostingOperation = CustomJsonOperation;
/** Operations that need the active key: always signed in the user's own wallet. */
export type ActiveOperation = PostingAuthorityUpdateOperation;

/** A posting-authority custom_json for one account. */
export function postingCustomJson(account: string, id: string, json: string): CustomJsonOperation {
  return ["custom_json", { required_auths: [], required_posting_auths: [account], id, json }];
}

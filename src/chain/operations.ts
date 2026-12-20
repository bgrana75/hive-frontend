/**
 * The operations the app broadcasts, as Hive's `[name, body]` pairs. Built by the entity `*.chain.ts`
 * modules (e.g. src/domain/like/like.chain.ts), sent by `broadcast`. Grows with each feature (vote,
 * comment, follow …); every one is posting-level until the wallet task.
 */
export type CustomJsonOperation = [
  "custom_json",
  { required_auths: string[]; required_posting_auths: string[]; id: string; json: string },
];

export type ChainOperation = CustomJsonOperation;

/** A posting-authority custom_json for one account. */
export function postingCustomJson(account: string, id: string, json: string): CustomJsonOperation {
  return ["custom_json", { required_auths: [], required_posting_auths: [account], id, json }];
}

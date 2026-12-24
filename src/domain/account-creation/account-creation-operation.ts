import type { AuthorityJson, CreateClaimedAccountOperation } from "@/lib/hive-operations";

/**
 * The ONE builder of the account creation operation (docs/AUTH.md §10 "The operation"). Pure.
 *
 * `create_claimed_account` with the app account as creator (it spends one of its claimed tokens),
 * the new name, and authorities of single keys we generated, weight 1, threshold 1. The posting
 * authority ALSO lists the app account (weight 1, threshold 1), so the server signer can act for the
 * new account at posting level from its first block, exactly as for users who granted it. Memo key,
 * empty json_metadata, no extensions. The recovery account becomes the creator (hived sets it from
 * `&creator` in create_claimed_account_evaluator).
 *
 * The account creator gateway (src/server/account-creator) accepts this shape and nothing else.
 */

export interface NewAccountPublicKeys {
  owner: string;
  active: string;
  posting: string;
  memo: string;
}

const singleKey = (key: string): AuthorityJson => ({ weight_threshold: 1, account_auths: [], key_auths: [[key, 1]] });

export function createAccountOperation(creator: string, name: string, keys: NewAccountPublicKeys): CreateClaimedAccountOperation {
  return [
    "create_claimed_account",
    {
      creator,
      new_account_name: name,
      owner: singleKey(keys.owner),
      active: singleKey(keys.active),
      posting: { weight_threshold: 1, account_auths: [[creator, 1]], key_auths: [[keys.posting, 1]] },
      memo_key: keys.memo,
      json_metadata: "",
      extensions: [],
    },
  ];
}

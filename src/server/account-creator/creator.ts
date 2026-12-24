import "server-only";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { isDuplicateTransactionError } from "@/lib/hive-errors";
import {
  generateAccountKeys,
  isPublicKey,
  loadSigningKey,
  type AccountPublicKeys,
  type HiveOperation,
  type SigningKey,
  type UnsignedTransaction,
} from "@/server/hive-crypto";
import type { HeadBlock } from "@/server/hive-rpc";

/**
 * The account creator (docs/AUTH.md §10): the only code that holds the app account's ACTIVE key,
 * for exactly one thing: `create_claimed_account` with the app account as creator, in the one
 * shape the domain builder makes (`createAccountOperation`), alone in its transaction. Nothing
 * else can be signed with it, ever: no transfer, no account_update, no claim_account, no
 * custom_json with active authority, no second operation in the same transaction.
 *
 * Before the key signs anything it must pass the startup check against the chain: it is in the
 * app account's ACTIVE authority with enough weight to sign alone, and it is NOT one of its OWNER
 * keys (an owner key here is refused outright). The check compares public keys derived from the
 * key, never prints anything about it, and runs again every KEY_CHECK_TTL_MS.
 *
 * The key lives only in this closure as an opaque SigningKey; it is never returned, logged or
 * serialised, and errors never carry it, a signature, a generated key or the transaction.
 */

export const TRANSACTION_EXPIRATION_MS = 60_000;
/** How long a passed key check is trusted before the chain is asked again. */
export const KEY_CHECK_TTL_MS = 10 * 60_000;

const OPERATION_KEYS = ["creator", "new_account_name", "owner", "active", "posting", "memo_key", "json_metadata", "extensions"];
const AUTHORITY_KEYS = ["weight_threshold", "account_auths", "key_auths"];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const hasKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

/** `[[entry, 1]]` exactly: one pair, weight the integer 1. Returns the entry or null. */
function singleWeightOne(list: unknown): unknown {
  if (!Array.isArray(list) || list.length !== 1) return null;
  const [pair] = list;
  if (!Array.isArray(pair) || pair.length !== 2 || pair[1] !== 1) return null;
  return pair[0];
}

/**
 * One authority of the allowed shape: threshold 1, exactly one key of weight 1 (a valid public
 * key), and `accountAuth` as its only account entry (weight 1) or no account entry at all.
 * Returns the key, or null.
 */
function singleKeyAuthority(authority: unknown, accountAuth: string | null): string | null {
  if (!isPlainObject(authority) || !hasKeys(authority, AUTHORITY_KEYS) || authority.weight_threshold !== 1) return null;
  if (accountAuth === null) {
    if (!Array.isArray(authority.account_auths) || authority.account_auths.length !== 0) return null;
  } else if (singleWeightOne(authority.account_auths) !== accountAuth) return null;
  const key = singleWeightOne(authority.key_auths);
  return isPublicKey(key) ? key : null;
}

/**
 * THE allow-list of the active key (docs/AUTH.md §10 "The allow-list"): whether `operation` is
 * exactly the account creation this app makes, for `creator`:
 *
 * - name `create_claimed_account`, body with exactly the keys creator, new_account_name, owner,
 *   active, posting, memo_key, json_metadata, extensions (so no `fee`, no `delegation`);
 * - `creator` = the app account; `new_account_name` a valid Hive account name, not the creator;
 * - owner and active: threshold 1, no account entries, exactly one valid key of weight 1;
 * - posting: threshold 1, exactly one valid key of weight 1, and exactly one account entry, the
 *   creator, weight 1;
 * - `memo_key` a valid public key; the four keys pairwise different, and none of them the
 *   creator's own active key (`creatorKey`);
 * - `json_metadata` exactly "" and `extensions` exactly [].
 */
export function isCreatableOperation(operation: unknown, creator: string, creatorKey: string | null = null): boolean {
  if (!Array.isArray(operation) || operation.length !== 2 || operation[0] !== "create_claimed_account") return false;
  const body: unknown = operation[1];
  if (!isPlainObject(body) || !hasKeys(body, OPERATION_KEYS)) return false;
  if (body.creator !== creator || typeof body.new_account_name !== "string" || !isAccountName(body.new_account_name) || body.new_account_name === creator) return false;
  if (body.json_metadata !== "" || !Array.isArray(body.extensions) || body.extensions.length !== 0) return false;
  const owner = singleKeyAuthority(body.owner, null);
  const active = singleKeyAuthority(body.active, null);
  const posting = singleKeyAuthority(body.posting, creator);
  const memo = isPublicKey(body.memo_key) ? body.memo_key : null;
  if (owner === null || active === null || posting === null || memo === null) return false;
  const keys = [owner, active, posting, memo];
  return new Set(keys).size === 4 && (creatorKey === null || !keys.includes(creatorKey));
}

export type CreatorStatus =
  | "ready"
  /** ACCOUNT_CREATION_ENABLED is not true. */
  | "switched-off"
  /** HIVEBRAPP_ACTIVE_KEY is not set. */
  | "not-configured"
  /** HIVEBRAPP_ACTIVE_KEY is not a valid private key. */
  | "invalid-key"
  /** The key is not in the app account's active authority (or cannot sign alone). */
  | "key-mismatch"
  /** The key is one of the app account's OWNER keys: refused, never used. */
  | "owner-key"
  /** The key has not been checked against the chain yet (or the chain could not be asked). */
  | "unchecked";

export type CreatorErrorKind =
  | Exclude<CreatorStatus, "ready">
  /** Not the one allowed operation shape. Nothing was signed. */
  | "not-allowed"
  /** The chain refused the transaction (the message's gist is in `reason`). */
  | "rejected"
  /** No node answered: the transaction may or may not have reached the chain. */
  | "unavailable";

export class CreatorError extends Error {
  readonly kind: CreatorErrorKind;
  readonly txId: string | null;
  /** For "rejected": a short, key-free classification of the node's message. */
  readonly reason: "no-tokens" | "name-taken" | "other" | null;

  constructor(kind: CreatorErrorKind, txId: string | null = null, reason: CreatorError["reason"] = null) {
    super(`account-creator: ${kind}`);
    this.name = "CreatorError";
    this.kind = kind;
    this.txId = txId;
    this.reason = reason;
  }
}

/** The app account's active and owner authorities as the chain has them now (for the startup check). */
export interface CreatorAuthorities {
  active: { weight_threshold: number; key_auths: readonly (readonly [string, number])[] };
  owner: { key_auths: readonly (readonly [string, number])[] };
  pendingClaimedAccounts: number;
}

export interface CreatorDeps {
  /** The kill switch ACCOUNT_CREATION_ENABLED, read on every call. */
  enabled: () => boolean;
  /** The app account (the creator). */
  creator: string;
  /** The WIF from the environment, or null. Read once. */
  readKey: () => string | null;
  /** The creator's authorities and token balance from the chain; null when the account does not exist. Throws when no node answers. */
  readAuthorities: () => Promise<CreatorAuthorities | null>;
  getHeadBlock: () => Promise<HeadBlock>;
  broadcast: (transaction: unknown) => Promise<void>;
  /** Errors from `broadcast`: whether the chain refused (vs no answer) and its message. */
  describeError: (error: unknown) => { refused: boolean; message: string };
  now?: () => number;
}

export interface AccountCreator {
  /** The status without asking the chain (a passed check is remembered for KEY_CHECK_TTL_MS). */
  status(): CreatorStatus;
  /** Runs the startup check against the chain when due; returns the status after it. Never throws. */
  checkKey(): Promise<CreatorStatus>;
  /** The creator's claimed account tokens (`pending_claimed_accounts`). Throws when no node answers. */
  tokenBalance(): Promise<number>;
  /**
   * Signs `operation` (which must pass `isCreatableOperation`) alone in a transaction with the active
   * key and broadcasts it. Needs status "ready" (switch on, key checked). Throws CreatorError.
   */
  createAccount(operation: HiveOperation): Promise<{ txId: string }>;
}

/**
 * Keys for a new account (docs/AUTH.md §10 "Keys"): four independent random keys from the
 * hive-crypto gateway; the owner key's WIF goes straight into `seal` (custody, which encrypts it
 * and checks it opens again) and is dropped. Only the public keys and the sealed record come out.
 */
export function prepareAccountKeys<Sealed>(
  account: string,
  seal: (account: string, ownerWif: string, ownerPublicKey: string) => Sealed,
): { publicKeys: AccountPublicKeys; sealed: Sealed } {
  const { publicKeys, ownerWif } = generateAccountKeys();
  return { publicKeys, sealed: seal(account, ownerWif, publicKeys.owner) };
}

const chainTime = (date: Date) => date.toISOString().slice(0, 19);

/** A key-free gist of a node's refusal. */
function refusalReason(message: string): CreatorError["reason"] {
  if (/has no claimed accounts|pending_claimed_accounts/i.test(message)) return "no-tokens";
  if (/already exists|uniqueness constraint/i.test(message)) return "name-taken";
  return "other";
}

export function createAccountCreator(deps: CreatorDeps): AccountCreator {
  const now = deps.now ?? Date.now;
  let key: SigningKey | null | undefined;
  let check: { status: "ready" | "key-mismatch" | "owner-key"; at: number } | null = null;

  const loadKey = (): SigningKey | "not-configured" | "invalid-key" => {
    if (key === undefined) {
      const wif = deps.readKey();
      if (wif === null) return "not-configured";
      key = loadSigningKey(wif);
    }
    return key ?? "invalid-key";
  };

  const status = (): CreatorStatus => {
    if (!deps.enabled()) return "switched-off";
    const loaded = loadKey();
    if (typeof loaded === "string") return loaded;
    // An owner key stays refused until the process restarts with another key.
    if (check?.status === "owner-key") return "owner-key";
    if (!check || now() - check.at > KEY_CHECK_TTL_MS) return "unchecked";
    return check.status;
  };

  const checkKey = async (): Promise<CreatorStatus> => {
    const current = status();
    if (current !== "unchecked") return current;
    const loaded = loadKey() as SigningKey;
    try {
      const authorities = await deps.readAuthorities();
      if (!authorities) {
        check = { status: "key-mismatch", at: now() };
      } else if (authorities.owner.key_auths.some(([publicKey]) => publicKey === loaded.publicKey)) {
        check = { status: "owner-key", at: now() };
      } else {
        const entry = authorities.active.key_auths.find(([publicKey]) => publicKey === loaded.publicKey);
        check = { status: entry && entry[1] >= authorities.active.weight_threshold ? "ready" : "key-mismatch", at: now() };
      }
    } catch {
      return "unchecked";
    }
    return status();
  };

  return {
    status,
    checkKey,
    async tokenBalance() {
      const authorities = await deps.readAuthorities();
      return authorities?.pendingClaimedAccounts ?? 0;
    },
    async createAccount(operation) {
      const current = await checkKey();
      if (current !== "ready") throw new CreatorError(current);
      const signingKey = loadKey() as SigningKey;
      if (!isCreatableOperation(operation, deps.creator, signingKey.publicKey)) throw new CreatorError("not-allowed");

      let head: HeadBlock;
      try {
        head = await deps.getHeadBlock();
      } catch {
        throw new CreatorError("unavailable");
      }
      const unsigned: UnsignedTransaction = {
        ref_block_num: head.refBlockNum,
        ref_block_prefix: head.refBlockPrefix,
        expiration: chainTime(new Date(head.time.getTime() + TRANSACTION_EXPIRATION_MS)),
        operations: [operation],
        extensions: [],
      };
      const { transaction, txId } = signingKey.signTransaction(unsigned);
      // The kill switch is checked again right before the transaction leaves.
      if (!deps.enabled()) throw new CreatorError("switched-off");
      try {
        await deps.broadcast(transaction);
      } catch (error) {
        const { refused, message } = deps.describeError(error);
        if (refused && isDuplicateTransactionError(message)) return { txId };
        if (!refused) throw new CreatorError("unavailable", txId);
        throw new CreatorError("rejected", txId, refusalReason(message));
      }
      return { txId };
    },
  };
}

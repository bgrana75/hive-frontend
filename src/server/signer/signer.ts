import "server-only";

import { loadSigningKey, type HiveOperation, type SigningKey, type UnsignedTransaction } from "@/server/hive-crypto";
import type { HeadBlock } from "@/server/hive-rpc";
import { isDuplicateTransactionError, isMissingAuthorityError, isResourceCreditError } from "@/lib/hive-errors";

/**
 * The server signer (docs/AUTH.md §4): the only code that holds the app account's posting key.
 * It signs and broadcasts transactions of allow-listed posting operations that the signing DAL
 * (src/domain/signing) built from validated input, for users who granted the app account posting
 * authority. Everything else is refused here a second time, by shape.
 *
 * The key lives only in this closure as an opaque SigningKey (src/server/hive-crypto); it is never
 * returned, logged or serialised, and errors never carry it, a signature or the transaction.
 */

/** Transactions expire this long after the head block: short, so a stuck one cannot land much later. */
export const TRANSACTION_EXPIRATION_MS = 60_000;
/** Most operations in one transaction (a like batch is at most 5). */
export const MAX_OPERATIONS_PER_TRANSACTION = 5;
/** Longest custom_json payload accepted (the chain's limit is 8 KiB). */
const MAX_CUSTOM_JSON_LENGTH = 8_192;

/**
 * The custom_json ids the server may sign (the safety net behind the domain's builder registry).
 * Grows with each posting-level feature, together with the operation names below; never a
 * catch-all: games and layer-2 apps accept posting-key custom_json for things of value.
 */
export const SIGNABLE_CUSTOM_JSON_IDS: ReadonlySet<string> = new Set(["like"]);
const SIGNABLE_OPERATIONS: ReadonlySet<string> = new Set(["custom_json"]);

export type SignerStatus =
  | "ready"
  /** SERVER_SIGNING_ENABLED is not true: the kill switch is on. */
  | "switched-off"
  /** HIVEBRAPP_POSTING_KEY is not set. */
  | "not-configured"
  /** HIVEBRAPP_POSTING_KEY is not a valid private key. */
  | "invalid-key";

export type SignerErrorKind =
  | Exclude<SignerStatus, "ready">
  /** An operation outside the allow-list, or a malformed batch. Nothing was signed. */
  | "not-allowed"
  /** The chain refused: the acting account has too few Resource Credits. */
  | "rc-exhausted"
  /** The chain refused: the app account is not in the account's posting authority (revoked). */
  | "authority-missing"
  /** The chain refused for another reason. */
  | "rejected"
  /** No node answered; the transaction may or may not have reached the chain. */
  | "unavailable";

export class SignerError extends Error {
  readonly kind: SignerErrorKind;
  /** The transaction id when one was signed (broadcast failures), for the audit. */
  readonly txId: string | null;

  constructor(kind: SignerErrorKind, txId: string | null = null) {
    super(`signer: ${kind}`);
    this.name = "SignerError";
    this.kind = kind;
    this.txId = txId;
  }
}

export interface SignerDeps {
  /** The kill switch: false stops all signing at once. Read on every call. */
  enabled: () => boolean;
  /** The WIF key from the environment, or null. Read once, on first use. */
  readKey: () => string | null;
  getHeadBlock: () => Promise<HeadBlock>;
  broadcast: (transaction: unknown) => Promise<void>;
  /** Errors from `broadcast`: their kind ("rpc" = the chain refused) and message. */
  describeError: (error: unknown) => { refused: boolean; message: string };
  onKeyInvalid?: () => void;
}

export interface Signer {
  status(): SignerStatus;
  /** Signs `operations` in one transaction with the app account's key and broadcasts it. Throws SignerError. */
  signAndBroadcast(operations: readonly HiveOperation[]): Promise<{ txId: string }>;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether one operation has an allow-listed shape: a posting-level operation for exactly one account. */
export function isSignableOperation(operation: HiveOperation): boolean {
  const [name, body] = operation;
  if (!SIGNABLE_OPERATIONS.has(name) || !isPlainObject(body)) return false;
  if (name === "custom_json") {
    const { required_auths: active, required_posting_auths: posting, id, json } = body;
    return (
      Array.isArray(active) &&
      active.length === 0 &&
      Array.isArray(posting) &&
      posting.length === 1 &&
      typeof posting[0] === "string" &&
      typeof id === "string" &&
      SIGNABLE_CUSTOM_JSON_IDS.has(id) &&
      typeof json === "string" &&
      json.length <= MAX_CUSTOM_JSON_LENGTH
    );
  }
  return false;
}

const chainTime = (date: Date) => date.toISOString().slice(0, 19);

export function createSigner(deps: SignerDeps): Signer {
  let key: SigningKey | null | undefined;

  const loadKey = (): SigningKey | "not-configured" | "invalid-key" => {
    if (key === undefined) {
      const wif = deps.readKey();
      if (wif === null) return "not-configured";
      key = loadSigningKey(wif);
      if (key === null) deps.onKeyInvalid?.();
    }
    return key ?? "invalid-key";
  };

  const status = (): SignerStatus => {
    if (!deps.enabled()) return "switched-off";
    const loaded = loadKey();
    return typeof loaded === "string" ? loaded : "ready";
  };

  return {
    status,
    async signAndBroadcast(operations) {
      const current = status();
      if (current !== "ready") throw new SignerError(current);
      if (operations.length === 0 || operations.length > MAX_OPERATIONS_PER_TRANSACTION || !operations.every(isSignableOperation)) {
        throw new SignerError("not-allowed");
      }
      const signingKey = loadKey() as SigningKey;

      let head: HeadBlock;
      try {
        head = await deps.getHeadBlock();
      } catch {
        throw new SignerError("unavailable");
      }
      const unsigned: UnsignedTransaction = {
        ref_block_num: head.refBlockNum,
        ref_block_prefix: head.refBlockPrefix,
        expiration: chainTime(new Date(head.time.getTime() + TRANSACTION_EXPIRATION_MS)),
        operations,
        extensions: [],
      };
      const { transaction, txId } = signingKey.signTransaction(unsigned);

      // The kill switch is checked again right before the transaction leaves.
      if (!deps.enabled()) throw new SignerError("switched-off");
      try {
        await deps.broadcast(transaction);
      } catch (error) {
        const { refused, message } = deps.describeError(error);
        if (refused && isDuplicateTransactionError(message)) return { txId };
        if (!refused) throw new SignerError("unavailable", txId);
        if (isResourceCreditError(message)) throw new SignerError("rc-exhausted", txId);
        if (isMissingAuthorityError(message)) throw new SignerError("authority-missing", txId);
        throw new SignerError("rejected", txId);
      }
      return { txId };
    },
  };
}

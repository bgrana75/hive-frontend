import "server-only";

import { z } from "zod";

import { env } from "@/config/env";
import { readAppActiveKey } from "@/config/creator-key";
import { SITE } from "@/config/site";
import { custody, type SealedOwnerKey } from "@/server/custody";
import type { AccountPublicKeys } from "@/server/hive-crypto";
import { broadcastTransaction, getHeadBlock, hiveRpc, HiveRpcError } from "@/server/hive-rpc";
import { singleton } from "@/server/singleton";

import { createAccountCreator, prepareAccountKeys, type AccountCreator, type CreatorAuthorities } from "./creator";

export type { CreatorErrorKind, CreatorStatus } from "./creator";
export { CreatorError } from "./creator";
export type { SealedOwnerKey } from "@/server/custody";
export type { AccountPublicKeys } from "@/server/hive-crypto";

/**
 * The account creator gateway (docs/AUTH.md §10). Only the account creation DAL
 * (src/domain/account-creation/*.data.ts) may import it (lint boundary `boundaries/account-creator`),
 * and only this gateway may import the active key's module (`boundaries/creator-key`). The kill
 * switch is ACCOUNT_CREATION_ENABLED, read on every call.
 */

const keyAuthsSchema = z.array(z.tuple([z.string(), z.number().int()]));
const creatorSchema = z.array(
  z.object({
    name: z.string(),
    pending_claimed_accounts: z.coerce.number().int().nonnegative(),
    active: z.object({ weight_threshold: z.number().int(), key_auths: keyAuthsSchema }),
    owner: z.object({ key_auths: keyAuthsSchema }),
  }),
);

async function readCreatorAuthorities(): Promise<CreatorAuthorities | null> {
  const [found] = await hiveRpc.call("condenser_api.get_accounts", [[SITE.appAccount]], creatorSchema, { timeoutMs: 6_000 });
  if (!found || found.name !== SITE.appAccount) return null;
  return { active: found.active, owner: found.owner, pendingClaimedAccounts: found.pending_claimed_accounts };
}

export const accountCreator: AccountCreator = singleton("account-creator", () =>
  createAccountCreator({
    enabled: () => env.ACCOUNT_CREATION_ENABLED,
    creator: SITE.appAccount,
    readKey: readAppActiveKey,
    readAuthorities: readCreatorAuthorities,
    getHeadBlock,
    broadcast: broadcastTransaction,
    describeError: (error) =>
      error instanceof HiveRpcError ? { refused: error.kind === "rpc", message: error.message } : { refused: false, message: "" },
  }),
);

/** Whether custody can seal new keys (CUSTODY_ENCRYPTION_KEYS and ACCOUNT_CREATION_EMAIL_KEY set and valid). */
export const custodyReady = (): boolean => custody.status() === "ready" && custody.emailFingerprintReady();

/** New keys for `account`: the public keys, and the owner key sealed (and self-checked) for custody. Throws when custody is not ready. */
export const prepareNewAccountKeys = (account: string): { publicKeys: AccountPublicKeys; sealed: SealedOwnerKey } =>
  prepareAccountKeys(account, custody.seal);

/** The stage-1 self-check of a stored record right before broadcasting: it opens to `ownerPublicKey`. */
export const verifySealedOwnerKey = (account: string, sealed: SealedOwnerKey, ownerPublicKey: string): boolean =>
  custody.verify(account, sealed, ownerPublicKey);

/** The keyed fingerprint of a normalised email (the second uniqueness guard). Throws when not configured. */
export const emailFingerprint = (normalisedEmail: string): string => custody.emailFingerprint(normalisedEmail);
/** Whether the email fingerprint key is configured (linking checks the mailbox's queue only then). */
export const emailFingerprintReady = (): boolean => custody.emailFingerprintReady();

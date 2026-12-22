"use server";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { normaliseAccountInput, type ActionResult } from "@/domain/session/session";
import { authorizeAction, authorizeGoogleAction } from "@/domain/session/session.data";
import { getPostingAuthority } from "@/domain/user/user.data";
import { SITE } from "@/config/site";
import type { PostingAuthorityUpdateOperation } from "@/lib/hive-operations";
import { createLogger } from "@/server/logger";

import { hasAppAuthority, type AuthorityChange, type AuthorityRefusal } from "./app-authority";
import { invalidateAppAuthority, planAppAuthorityChange } from "./app-authority.data";

/**
 * Granting and revoking the app account's posting authority (docs/AUTH.md §4, §9). The server
 * builds the `account_update2` from the account's posting authority read fresh from the chain
 * (`planAuthorityChange`, the one builder); the user's wallet signs it with the ACTIVE key, through
 * src/chain. Our server never sees that key and never broadcasts this operation.
 *
 * Granting is offered to Google-linked users, for their linked account, and needs a recent Google
 * sign-in. Revoking only ever takes power away, so it is open to anyone signed in (wallet or Google,
 * linked or not), at any time, for their account or for an account they name (a Google user who
 * just unlinked): the server only builds an unsigned operation from public chain data, and only
 * that account's active key can sign it.
 */

const log = createLogger("app-authority.actions");
const changeSchema = z.object({
  change: z.enum(["grant", "revoke"]),
  /** Revoke only: the account to revoke for, when it is not the session's (just unlinked). */
  account: z.string().max(40).transform(normaliseAccountInput).refine(isAccountName).optional(),
});

export type PreparedChange = { kind: "unchanged" } | { kind: "update"; operation: PostingAuthorityUpdateOperation };

/**
 * The account a change is for. A grant: the session's linked account, Google-linked and recently
 * signed in. A revoke: the named account or the session's, for anyone signed in.
 */
async function accountFor(change: AuthorityChange, named?: string): Promise<{ ok: true; account: string } | { ok: false; error: string }> {
  if (change === "revoke") {
    const auth = await authorizeGoogleAction();
    if (auth.ok) {
      const account = named ?? auth.google.account;
      return account ? { ok: true, account } : { ok: false, error: "not-linked" };
    }
    if (auth.error !== "not-google") return auth;
    const wallet = await authorizeAction();
    return wallet.ok ? { ok: true, account: named ?? wallet.session.account } : wallet;
  }
  const auth = await authorizeGoogleAction();
  if (!auth.ok) return auth;
  if (!auth.google.account) return { ok: false, error: "not-linked" };
  if (!auth.google.recentSignIn) return { ok: false, error: "reauth-required" };
  return { ok: true, account: auth.google.account };
}

/** The operation to sign in the wallet, or `unchanged` when there is nothing to send. */
export async function prepareAuthorityChange(input: { change: string; account?: string }): Promise<ActionResult<PreparedChange>> {
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const target = await accountFor(parsed.data.change, parsed.data.change === "revoke" ? parsed.data.account : undefined);
  if (!target.ok) return { success: false, error: target.error };
  try {
    const plan = await planAppAuthorityChange(target.account, parsed.data.change);
    if (!plan) return { success: false, error: "account-not-found" };
    if (plan.kind === "refused") return { success: false, error: plan.reason satisfies AuthorityRefusal };
    return { success: true, data: plan };
  } catch (error) {
    log.error(`prepareAuthorityChange failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/**
 * After the wallet sent the change: drops the cached status and reads the chain again. The browser
 * asks a few times until the change is in a block (a few seconds).
 */
export async function confirmAuthorityChange(input: { change: string; account?: string }): Promise<ActionResult<{ status: "granted" | "missing" }>> {
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const target = await accountFor("revoke", parsed.data.change === "revoke" ? parsed.data.account : undefined);
  if (!target.ok) return { success: false, error: target.error };
  try {
    invalidateAppAuthority(target.account);
    const authority = await getPostingAuthority(target.account);
    return { success: true, data: { status: authority && hasAppAuthority(authority, SITE.appAccount) ? "granted" : "missing" } };
  } catch (error) {
    log.error(`confirmAuthorityChange failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

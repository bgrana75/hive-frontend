"use server";

import { z } from "zod";

import type { AuthorityState } from "@/domain/app-authority/app-authority";
import { invalidateAppAuthority } from "@/domain/app-authority/app-authority.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { issueChallenge, verifyChallenge } from "@/domain/session/challenge.data";
import { normaliseAccountInput, type ActionResult } from "@/domain/session/session";
import { authorizeGoogleAction, rotateSessionNow } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";
import { clientIp } from "@/server/request";

import { hasQueuedRequest, isCustodialAccount } from "@/domain/account-creation/account-creation.data";

import { authorityForSettings, canStartLink, linkAccount, unlinkAccount } from "./account-link.data";

/**
 * Linking a Hive account to the signed-in Google account, and unlinking it (docs/AUTH.md §3, §7).
 * Linking is two steps, like wallet login and with the same challenge:
 * 1. `startLink`: a one-time challenge with purpose "link", bound to this browser (cookie) and to
 *    this Google account (subject), for the account the user typed;
 * 2. the wallet signs it with the account's posting key (src/chain `walletLogin`), then
 *    `completeLink` verifies the signature against the account's on-chain posting authority and
 *    stores the link. The account comes from the challenge record, never from this call.
 * Both, and unlinking, need a Google sign-in from the last minutes (re-authentication), and rotate
 * the session token when they change what it may do.
 */

const log = createLogger("account-link.actions");
const linkSubject = (sub: string) => `google:${sub}`;

const failure = (error: unknown, name: string): ActionResult<never> => {
  log.error(`${name} failed: ${error instanceof Error ? error.name : "unknown"}`);
  return { success: false, error: "unavailable" };
};

const startSchema = z.object({ account: z.string().max(40).transform(normaliseAccountInput) });

export async function startLink(input: { account: string }): Promise<ActionResult<{ message: string }>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-account" };
  const auth = await authorizeGoogleAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { google } = auth;
  if (!google.recentSignIn) return { success: false, error: "reauth-required" };
  try {
    const blocked = await canStartLink(google.sub);
    if (blocked) return { success: false, error: blocked === "unknown-identity" ? "not-google" : blocked };
    if (await hasQueuedRequest(google.sub, google.email)) return { success: false, error: "creation-pending" };
    for (const [bucket, subject] of [
      ["loginChallengeIp", `ip:${await clientIp()}`],
      ["linkChallengeGoogle", `google:${google.sub}`],
    ] as const) {
      if (!(await hitRateLimit(bucket, subject)).allowed) return { success: false, error: "rate-limited" };
    }
    const issued = await issueChallenge("link", parsed.data.account, { subject: linkSubject(google.sub) });
    return issued.ok ? { success: true, data: { message: issued.message } } : { success: false, error: issued.error };
  } catch (error) {
    return failure(error, "startLink");
  }
}

const completeSchema = z.object({ signature: z.string().min(1).max(200) });

export async function completeLink(input: { signature: string }): Promise<ActionResult<{ account: string }>> {
  const parsed = completeSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "bad-signature" };
  const auth = await authorizeGoogleAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { google } = auth;
  if (!google.recentSignIn) return { success: false, error: "reauth-required" };
  try {
    if (!(await hitRateLimit("loginAttemptIp", `ip:${await clientIp()}`)).allowed) return { success: false, error: "rate-limited" };
    const verified = await verifyChallenge("link", parsed.data.signature, { subject: linkSubject(google.sub) });
    if (!verified.ok) return { success: false, error: verified.error };
    if (await hasQueuedRequest(google.sub, google.email)) return { success: false, error: "creation-pending" };
    const linked = await linkAccount(google.sub, verified.account);
    if (!linked.ok) return { success: false, error: linked.error === "unknown-identity" ? "not-google" : linked.error };
    invalidateAppAuthority(verified.account);
    await rotateSessionNow();
    return { success: true, data: { account: verified.account } };
  } catch (error) {
    return failure(error, "completeLink");
  }
}

/**
 * Unlinks the Hive account: Google sign-in no longer acts for it and the server stops signing for
 * it at once (every device). The app account's on-chain authority stays until the user revokes it
 * in their wallet; the settings page says so and offers the revoke.
 */
export async function unlink(): Promise<ActionResult<{ account: string | null; authority: AuthorityState }>> {
  const auth = await authorizeGoogleAction();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!auth.google.recentSignIn) return { success: false, error: "reauth-required" };
  try {
    // A custodial account has no keys of its own yet: unlinked, nobody could log in to it.
    if (auth.google.account && (await isCustodialAccount(auth.google.account))) return { success: false, error: "custodial" };
    const account = await unlinkAccount(auth.google.sub);
    if (account) invalidateAppAuthority(account);
    await rotateSessionNow();
    // The on-chain authority is not touched by unlinking: say whether it is still there.
    const authority = account ? await authorityForSettings(account) : "missing";
    return { success: true, data: { account, authority } };
  } catch (error) {
    return failure(error, "unlink");
  }
}

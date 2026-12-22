"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { createLogger } from "@/server/logger";
import { clientIp, isSameOrigin } from "@/server/request";

import { issueChallenge, verifyChallenge } from "./challenge.data";
import { normaliseAccountInput, WALLET_PROVIDERS, type ActionResult, type Session, type Viewer } from "./session";
import { createWalletSession, currentSessionOwner, endAllSessions, endSession, getViewerForClient } from "./session.data";

/**
 * Login and logout (docs/AUTH.md §2, wallet path). Two steps:
 * 1. `startWalletLogin`: the server issues a one-time challenge for the account (bound to this
 *    browser by an http-only cookie) and returns the text to sign.
 * 2. The browser has the wallet sign it with the posting key (src/chain), then
 *    `completeWalletLogin` verifies the signature against the account's on-chain posting authority
 *    and starts the session. The account comes from the challenge record, never from this call.
 */

const log = createLogger("session.actions");

const startSchema = z.object({
  account: z.string().max(40).transform(normaliseAccountInput),
  provider: z.enum(WALLET_PROVIDERS),
});

export async function startWalletLogin(input: { account: string; provider: string }): Promise<ActionResult<{ message: string }>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-account" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  const { account } = parsed.data;
  try {
    const ip = await clientIp();
    for (const [bucket, subject] of [
      ["loginChallengeIp", `ip:${ip}`],
      ["loginChallengeAccount", `account:${account}`],
    ] as const) {
      if (!(await hitRateLimit(bucket, subject)).allowed) return { success: false, error: "rate-limited" };
    }
    const issued = await issueChallenge("login", account);
    return issued.ok ? { success: true, data: { message: issued.message } } : { success: false, error: issued.error };
  } catch (error) {
    log.error(`startWalletLogin failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const completeSchema = z.object({
  signature: z.string().min(1).max(200),
  provider: z.enum(WALLET_PROVIDERS),
});

export async function completeWalletLogin(input: { signature: string; provider: string }): Promise<ActionResult<Session>> {
  const parsed = completeSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "bad-signature" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    if (!(await hitRateLimit("loginAttemptIp", `ip:${await clientIp()}`)).allowed) {
      return { success: false, error: "rate-limited" };
    }
    const verified = await verifyChallenge("login", parsed.data.signature);
    if (!verified.ok) return { success: false, error: verified.error };
    return { success: true, data: await createWalletSession(verified.account, parsed.data.provider) };
  } catch (error) {
    log.error(`completeWalletLogin failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** Logs this browser out. Succeeds when there was no session too. */
export async function logout(): Promise<ActionResult> {
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    await endSession();
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`logout failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/**
 * Logs the person out on every device: every session of the Hive account and of the Google account
 * linked to it (or, for a Google sign-in without a link, every session of that Google account).
 */
export async function logoutEverywhere(): Promise<ActionResult<{ ended: number }>> {
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    const owner = await currentSessionOwner();
    if (!owner) return { success: false, error: "not-logged-in" };
    return { success: true, data: { ended: await endAllSessions(owner) } };
  } catch (error) {
    log.error(`logoutEverywhere failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** The browser's viewer again, after something changed it (a link, an unlink, a granted authority). */
export async function refreshViewer(): Promise<ActionResult<Viewer>> {
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  return { success: true, data: await getViewerForClient() };
}

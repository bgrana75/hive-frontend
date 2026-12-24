"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeGoogleAction, rotateSessionNow } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";
import { clientIp } from "@/server/request";

import type { CreationRefusal, CreationStatus, NameAvailability } from "./account-creation";
import { cancelRequest, checkNameAvailability, getCreationStatus, requestAccount, type CreationRequester } from "./account-creation.data";

/**
 * Account creation for a Google sign-in without a Hive account (docs/AUTH.md §10). Every action
 * checks the origin and that this browser is signed in with Google; the Google account and email
 * come from the session, never from the input. Asking for an account needs a recent Google sign-in,
 * like linking (a stolen old session cannot spend the one creation).
 */

const log = createLogger("account-creation.actions");

const failure = (error: unknown, name: string): ActionResult<never> => {
  log.error(`${name} failed: ${error instanceof Error ? error.name : "unknown"}`);
  return { success: false, error: "unavailable" };
};

type Authorized = { ok: true; requester: CreationRequester; recentSignIn: boolean } | { ok: false; error: string };

async function authorize(): Promise<Authorized> {
  const auth = await authorizeGoogleAction();
  if (!auth.ok) return { ok: false, error: auth.error };
  const { sub, email, account, recentSignIn } = auth.google;
  return { ok: true, requester: { sub, email, account }, recentSignIn };
}

/** The signed-in Google user's own request, or whether they may ask for an account. */
export async function getMyAccountCreation(): Promise<ActionResult<CreationStatus>> {
  const auth = await authorize();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("accountCreationStatus", `google:${auth.requester.sub}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: await getCreationStatus(auth.requester) };
  } catch (error) {
    return failure(error, "getMyAccountCreation");
  }
}

const nameSchema = z.object({ name: z.string().max(40) });

/** Live check of a name while typing: our policy, other requests, the chain. */
export async function checkAccountName(input: { name: string }): Promise<ActionResult<NameAvailability>> {
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid" };
  const auth = await authorize();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("accountNameCheck", `google:${auth.requester.sub}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: await checkNameAvailability(parsed.data.name) };
  } catch (error) {
    return failure(error, "checkAccountName");
  }
}

const requestSchema = z.object({ name: z.string().max(40), consent: z.literal(true) });

/** Joins the queue for a new account named `name`; `consent` is the checkbox (custody explained). */
export async function requestNewAccount(input: { name: string; consent: boolean }): Promise<ActionResult<CreationStatus>> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "consent-required" };
  const auth = await authorize();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!auth.recentSignIn) return { success: false, error: "reauth-required" };
  try {
    const queued = await requestAccount(auth.requester, parsed.data.name, await clientIp());
    if (!queued.ok) return { success: false, error: queued.error satisfies CreationRefusal | "name-unavailable" | "unknown" };
    return { success: true, data: await getCreationStatus(auth.requester) };
  } catch (error) {
    return failure(error, "requestNewAccount");
  }
}

/** Leaves the queue (only while waiting; once creation started it finishes). */
export async function cancelNewAccount(): Promise<ActionResult<CreationStatus>> {
  const auth = await authorize();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await cancelRequest(auth.requester.sub))) return { success: false, error: "not-cancellable" };
    return { success: true, data: await getCreationStatus(auth.requester) };
  } catch (error) {
    return failure(error, "cancelNewAccount");
  }
}

/**
 * After the account was created and linked: the session's privilege changed (it now acts for a
 * Hive account through the server signer), so its token is replaced, as after linking.
 */
export async function confirmCreatedAccount(): Promise<ActionResult> {
  const auth = await authorize();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!auth.requester.account) return { success: false, error: "not-created" };
  try {
    await rotateSessionNow();
    return { success: true, data: undefined };
  } catch (error) {
    return failure(error, "confirmCreatedAccount");
  }
}

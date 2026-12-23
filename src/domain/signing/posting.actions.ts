"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { afterBroadcast } from "./after-broadcast.data";
import { isSigningAction, signingBuilder, type SigningAction, type SigningInput } from "./signing";
import { signForUser } from "./signing.data";

/**
 * The two Server Actions every posting-level action uses (docs/AUTH.md §9), whichever it is:
 *
 * - `signPosting`: the server route. Our server builds the operations itself from the validated
 *   input, for the session's account, signs them with the app account's key and broadcasts them
 *   (src/domain/signing), then applies the action's effects (after-broadcast.data.ts).
 * - `recordPosting`: the wallet route. The user's wallet has broadcast the same operations; this
 *   applies the same effects. The browser's word changes only that user's own view (pending
 *   state, their interest signals) and caches; it is never counted as a fact.
 *
 * The acting account is always the session's; `action` must be in the registry and `input` valid
 * for it (signing.ts).
 */

const log = createLogger("posting.actions");

const TX_ID = z
  .string()
  .regex(/^[0-9a-f]{40}$/i)
  .nullable();

function parse(action: unknown, input: unknown): { action: SigningAction; input: SigningInput<SigningAction> } | null {
  if (!isSigningAction(action)) return null;
  const parsed = signingBuilder(action).input.safeParse(input);
  return parsed.success ? { action, input: parsed.data as SigningInput<SigningAction> } : null;
}

export async function signPosting(action: string, input: unknown): Promise<ActionResult<{ txId: string }>> {
  const valid = parse(action, input);
  if (!valid) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const signed = await signForUser(auth.session, valid.action, valid.input);
    if (!signed.ok) return { success: false, error: signed.error };
    await afterBroadcast(auth.session.account, valid.action, valid.input, signed.txId).catch((error: unknown) => {
      // Broadcast already happened: the effects are a convenience, their failure is not the user's.
      log.error(`${valid.action} effects failed: ${error instanceof Error ? error.name : "unknown"}`);
    });
    return { success: true, data: { txId: signed.txId } };
  } catch (error) {
    log.error(`signPosting ${valid.action} failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

export async function recordPosting(action: string, input: unknown, txId: string | null): Promise<ActionResult> {
  const valid = parse(action, input);
  const tx = TX_ID.safeParse(txId);
  if (!valid || !tx.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit(signingBuilder(valid.action).recordLimit, `account:${auth.session.account}`)).allowed) {
      return { success: false, error: "rate-limited" };
    }
    await afterBroadcast(auth.session.account, valid.action, valid.input, tx.data);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`recordPosting ${valid.action} failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

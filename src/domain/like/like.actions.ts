"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { signForUser } from "@/domain/signing/signing.data";
import { createLogger } from "@/server/logger";

import { likeIntentsSchema } from "./like";
import { recordPendingLikes } from "./like-viewer.data";

const log = createLogger("like.actions");

const recordSchema = z.object({
  intents: likeIntentsSchema,
  /** A Hive transaction id (40 hex characters) when the wallet reported one. */
  txId: z
    .string()
    .regex(/^[0-9a-f]{40}$/i)
    .nullable(),
});

/**
 * Records likes and unlikes the user's wallet has just broadcast (src/domain/like/like.chain.ts) as
 * pending, so the user's heart survives a reload until the ingest sees the operations on chain.
 * The account is the session's; the browser's word is never counted as a like (see
 * `recordPendingLikes`).
 */
export async function recordLikes(input: { intents: { author: string; permlink: string; action: string }[]; txId: string | null }): Promise<ActionResult> {
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("likeRecord", `account:${auth.session.account}`)).allowed) {
      return { success: false, error: "rate-limited" };
    }
    await recordPendingLikes(auth.session.account, parsed.data.intents, parsed.data.txId);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`recordLikes failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const serverSchema = z.object({ intents: likeIntentsSchema });

/**
 * Likes for a session that signs by server (docs/AUTH.md §9): our server builds the like operations
 * itself from these intents, for the session's account, signs them with the app account's key and
 * broadcasts them (src/domain/signing), then records them as pending exactly as for a wallet
 * broadcast. Pending means the same in both modes: a node accepted the transaction (we know its id),
 * the ingest has not seen it in a block yet; it changes only this user's view, never `like_count`.
 */
export async function sendLikesSignedByServer(input: { intents: { author: string; permlink: string; action: string }[] }): Promise<ActionResult<{ txId: string }>> {
  const parsed = serverSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const signed = await signForUser(auth.session, "like", parsed.data);
    if (!signed.ok) return { success: false, error: signed.error };
    await recordPendingLikes(auth.session.account, parsed.data.intents, signed.txId);
    return { success: true, data: { txId: signed.txId } };
  } catch (error) {
    log.error(`sendLikesSignedByServer failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

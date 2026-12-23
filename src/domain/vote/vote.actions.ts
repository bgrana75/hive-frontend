"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { DEFAULT_VOTE_PREFERENCES, votePreferencesSchema, type VotePower, type VotePreferences } from "./vote";
import { getVotePower, getVotePreferences, saveVotePreferences as storeVotePreferences } from "./vote.data";

const log = createLogger("vote.actions");

/**
 * What the vote badge needs about the session account, read once per page when the viewer first
 * votes or opens the weight control: their voting power (for the estimate; null when no node
 * answered, and the badge then votes without an estimate) and their one-click weights.
 */
export async function loadVoteContext(): Promise<ActionResult<{ power: VotePower | null; preferences: VotePreferences }>> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("votePower", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    const [power, preferences] = await Promise.all([
      getVotePower(account).catch((error: unknown) => {
        log.error(`getVotePower failed: ${error instanceof Error ? error.name : "unknown"}`);
        return null;
      }),
      getVotePreferences(account).catch(() => DEFAULT_VOTE_PREFERENCES),
    ]);
    return { success: true, data: { power, preferences } };
  } catch (error) {
    log.error(`loadVoteContext failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** Saves the session account's one-click vote weights (/settings, and the weight control's last choice). */
export async function saveVotePreferences(input: VotePreferences): Promise<ActionResult> {
  const parsed = votePreferencesSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("postingRecord", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    await storeVotePreferences(auth.session.account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`saveVotePreferences failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

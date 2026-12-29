"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction, getSession } from "@/domain/session/session.data";
import { isSameOrigin } from "@/server/request";
import { createLogger } from "@/server/logger";

import {
  DEFAULT_VOTE_PREFERENCES,
  votePreferencesSchema,
  votersQuerySchema,
  type VotePower,
  type VotePreferences,
  type Voter,
  type VotersPage,
  type VotersQuery,
  type VotersSummary,
  type ViewerMana,
} from "./vote";
import { getViewerMana, getVoterOf, getVotePower, getVotePreferences, getVotersPage, getVotersSummary, saveVotePreferences as storeVotePreferences } from "./vote.data";

const log = createLogger("vote.actions");

/**
 * What the vote badge needs about the session account, read once per page when the viewer first
 * votes or opens the weight control: their voting power (for the estimate; null when no node
 * answered, and the badge then votes without an estimate) and their starting weights.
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

/**
 * The session account's resource bars (voting power, Resource Credits) for the header: the stored
 * manabars, from which the browser computes the level at each moment. Only the session's own
 * account; null data when the account was not found. Never throws.
 */
export async function loadViewerMana(): Promise<ActionResult<ViewerMana | null>> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("viewerMana", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: await getViewerMana(account) };
  } catch (error) {
    log.error(`loadViewerMana failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** Saves the session account's starting vote weights (/settings, and the weight control's last choice). */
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

export interface VotersResult extends VotersPage {
  /** With the first page only: the count and net rshares of all current votes. */
  summary: VotersSummary | null;
  /** With the first page only: the logged-in viewer's own vote (pinned first), or null. */
  mine: Voter | null;
  /** The server's time, the reference for "5m ago". */
  asOf: string;
}

/**
 * One page of an item's voters (the list behind the payout amount). Public chain data: no session
 * needed; the origin is checked and pages are rate-limited per account, or per IP when logged out.
 * The first page also carries the count and, for a logged-in viewer, their own vote.
 */
export async function loadVoters(input: VotersQuery): Promise<ActionResult<VotersResult>> {
  const parsed = votersQuerySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  const { author, permlink, sort, cursor } = parsed.data;
  try {
    if (!(await hitRequesterRateLimit("voters")).allowed) return { success: false, error: "rate-limited" };
    const session = await getSession();
    const first = cursor === null;
    const [page, summary, mine] = await Promise.all([
      getVotersPage(author, permlink, sort, cursor),
      first ? getVotersSummary(author, permlink) : null,
      first && session ? getVoterOf(author, permlink, session.account) : null,
    ]);
    return { success: true, data: { ...page, summary, mine, asOf: new Date().toISOString() } };
  } catch (error) {
    log.error(`loadVoters failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

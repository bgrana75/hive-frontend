"use server";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";
import { logUnlessRefused } from "@/server/refusal";

import { GOVERNANCE, GOVERNANCE_TAGS, parseProposalCursor, parseWitnessCursor, PROPOSAL_TABS, type ProposalPage, type Witness, type WitnessPage } from "./governance";
import { findWitness, getProposalPage, getVotedWitnesses, getWitnessPage, invalidateGovernance } from "./governance.data";

const log = createLogger("governance.actions");

const failure = (name: string, error: unknown): ActionResult<never> => {
  logUnlessRefused(log, name, error);
  return { success: false, error: "unavailable" };
};

/** A read's answer, or "unavailable" when it was refused now (null; nothing to log). */
const orUnavailable = <T>(data: T | null): ActionResult<T> => (data === null ? { success: false, error: "unavailable" } : { success: true, data });

/** The next page of witnesses (Load more). Public: the same cached pages the page reads. */
export async function loadMoreWitnesses(cursor: string): Promise<ActionResult<WitnessPage>> {
  if (typeof cursor !== "string" || !parseWitnessCursor(cursor)) return { success: false, error: "invalid-input" };
  try {
    if (!(await hitRequesterRateLimit("governanceRead")).allowed) return { success: false, error: "rate-limited" };
    return orUnavailable(await getWitnessPage(cursor));
  } catch (error) {
    return failure("loadMoreWitnesses", error);
  }
}

/** A witness by exact account name, for a search outside the pages already shown. Public. */
export async function lookupWitness(name: string): Promise<ActionResult<{ witness: Witness | null; asOf: string }>> {
  if (typeof name !== "string" || !isAccountName(name)) return { success: true, data: { witness: null, asOf: new Date().toISOString() } };
  try {
    if (!(await hitRequesterRateLimit("governanceRead")).allowed) return { success: false, error: "rate-limited" };
    return orUnavailable(await findWitness(name));
  } catch (error) {
    return failure("lookupWitness", error);
  }
}

const votedInput = z.array(z.string().refine(isAccountName)).min(1).max(GOVERNANCE.maxWitnessVotes);

/**
 * The witnesses the viewer votes for that the list has not loaded ("Your votes"), with their rank
 * where they are within the pages walked. Public data: the names come from the viewer's own state.
 */
export async function loadVotedWitnesses(names: string[]): Promise<ActionResult<WitnessPage[]>> {
  const input = votedInput.safeParse(names);
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    if (!(await hitRequesterRateLimit("governanceRead")).allowed) return { success: false, error: "rate-limited" };
    return orUnavailable(await getVotedWitnesses(input.data));
  } catch (error) {
    return failure("loadVotedWitnesses", error);
  }
}

const proposalInput = z.object({ tab: z.enum(PROPOSAL_TABS), cursor: z.string().refine((value) => parseProposalCursor(value) !== null) });

/** The next page of a proposals tab (Load more). Public. */
export async function loadMoreProposals(tab: string, cursor: string): Promise<ActionResult<ProposalPage>> {
  const input = proposalInput.safeParse({ tab, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    if (!(await hitRequesterRateLimit("governanceRead")).allowed) return { success: false, error: "rate-limited" };
    return orUnavailable(await getProposalPage(input.data.tab, input.data.cursor));
  } catch (error) {
    return failure("loadMoreProposals", error);
  }
}

const listInput = z.enum(Object.keys(GOVERNANCE_TAGS) as [keyof typeof GOVERNANCE_TAGS, ...(keyof typeof GOVERNANCE_TAGS)[]]);

/**
 * After the session account's own vote or proxy change: its governance state and the list it
 * changed expire (Next.js re-renders the page in the response). The account comes from the session.
 */
export async function refreshGovernance(list: string): Promise<ActionResult> {
  const input = listInput.safeParse(list);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("governanceRefresh", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    invalidateGovernance(account, input.data);
    return { success: true, data: undefined };
  } catch (error) {
    return failure("refreshGovernance", error);
  }
}

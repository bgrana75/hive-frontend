"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { authorizeAction } from "@/domain/session/session.data";
import type { ActionResult } from "@/domain/session/session";

import { crossPostInputSchema, type CrossPostInput, type CrossPostProblem } from "./cross-post";
import { checkCrossPostFor } from "./cross-post.data";

/**
 * Whether the session's account may cross-post `input` now: the dialog asks before sending, on both
 * routes (the wallet signs on its own, so this is where its cross-posts meet our rules; the server
 * route checks again before signing). `problem` null means go ahead.
 */
export async function checkCrossPost(input: CrossPostInput): Promise<ActionResult<{ problem: CrossPostProblem | null }>> {
  const parsed = crossPostInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("crossPostCheck", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  const check = await checkCrossPostFor(account, parsed.data);
  return { success: true, data: { problem: check.ok ? null : check.problem } };
}

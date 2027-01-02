"use server";

import { z } from "zod";

import { MARKED_CURSOR_MAX_LENGTH } from "@/domain/post/marked-posts";
import type { PostFeedPage } from "@/domain/post/post";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { authorizeAction } from "@/domain/session/session.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";

import { notInterestedInputSchema } from "./not-interested";
import { setNotInterested } from "./not-interested.data";
import { getNotInterestedPage } from "./not-interested-page.data";

const log = createLogger("not-interested.actions");

/**
 * Marks or unmarks a post "Not interested" for the logged-in user (the post's menu, the toast's
 * Undo). Origin and session first; the account is always the session's; rate-limited. Errors are
 * codes the menu maps to a message. Nothing about the account or the post is logged.
 */
export async function markNotInterested(input: unknown): Promise<ActionResult> {
  const parsed = notInterestedInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("notInterested", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    await setNotInterested(account, parsed.data, parsed.data.notInterested);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`markNotInterested failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "failed" };
  }
}

const cursorSchema = z.string().min(1).max(MARKED_CURSOR_MAX_LENGTH);

/** The next page of the logged-in user's "Not interested" posts, for "Load more". */
export async function loadMoreNotInterested(cursor: string): Promise<ActionResult<PostFeedPage>> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await getNotInterestedPage(input.data);
    if (result.status !== "ok") return { success: false, error: "not-logged-in" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreNotInterested failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

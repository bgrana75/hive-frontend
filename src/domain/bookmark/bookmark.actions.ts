"use server";

import { z } from "zod";

import { MARKED_CURSOR_MAX_LENGTH } from "@/domain/post/marked-posts";
import type { PostFeedPage } from "@/domain/post/post";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { authorizeAction } from "@/domain/session/session.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";

import { bookmarkInputSchema } from "./bookmark";
import { getSavedPage, setBookmark } from "./bookmark.data";

const log = createLogger("bookmark.actions");

/**
 * Saves or unsaves a post for the logged-in user (the Save button). Origin and session first; the
 * account is always the session's; rate-limited. Errors are codes the button maps to a message.
 */
export async function saveBookmark(input: unknown): Promise<ActionResult> {
  const parsed = bookmarkInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("bookmark", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    await setBookmark(account, parsed.data, parsed.data.saved);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`saveBookmark failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "failed" };
  }
}

const cursorSchema = z.string().min(1).max(MARKED_CURSOR_MAX_LENGTH);

/** The next page of the logged-in user's saved posts, for "Load more". */
export async function loadMoreSavedPosts(cursor: string): Promise<ActionResult<PostFeedPage>> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await getSavedPage(input.data);
    if (result.status !== "ok") return { success: false, error: "not-logged-in" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreSavedPosts failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

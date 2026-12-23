"use server";

import { z } from "zod";

import { ACCOUNT_NAME_MAX_LENGTH, isPermlink } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { COMMENT_FETCH_LIMIT, COMMENT_SORTS, type CommentPage } from "./comment";
import { getComments, getCommentSource } from "./comment.data";

const log = createLogger("comment.actions");

const inputSchema = z.object({
  author: z.string().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
  permlink: z.string().min(1).max(256),
  sort: z.enum(COMMENT_SORTS),
  offset: z.number().int().min(1).max(COMMENT_FETCH_LIMIT),
});

/**
 * The next page of top-level comments under a post or comment, for "Load more comments". Read-only
 * and public (no session): it pages the same cached tree the first render used.
 */
export async function loadMoreComments(
  author: string,
  permlink: string,
  sort: string,
  offset: number,
): Promise<{ success: boolean; error?: string; data?: CommentPage }> {
  const input = inputSchema.safeParse({ author, permlink, sort, offset });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    const page = await getComments(input.data.author, input.data.permlink, input.data.sort, input.data.offset);
    return page ? { success: true, data: page } : { success: false, error: "not-found" };
  } catch (error) {
    log.error(`loadMoreComments failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

/** The markdown of one of the session account's own comments, for Edit (the author is the session's account). */
export async function loadCommentSource(permlink: string): Promise<ActionResult<{ body: string }>> {
  if (typeof permlink !== "string" || !isPermlink(permlink)) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("contentPreview", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    const body = await getCommentSource(auth.session.account, permlink);
    return body === null ? { success: false, error: "not-found" } : { success: true, data: { body } };
  } catch (error) {
    log.error(`loadCommentSource failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

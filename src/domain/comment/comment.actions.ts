"use server";

import { z } from "zod";

import { ARCHIVE_CURSOR_MAX_LENGTH } from "@/domain/content/content";
import { ACCOUNT_NAME_MAX_LENGTH, isAccountName, isPermlink } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { getAuthorComments } from "./author-comments.data";
import { COMMENT_FETCH_LIMIT, COMMENT_SORTS, type AuthorCommentPage, type CommentPage } from "./comment";
import { getComments, getCommentSource } from "./comment.data";
import type { CommentSource } from "./comment-operation";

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

/** One of the session account's own replies or snaps as Edit opens it (the author is the session's account). */
export async function loadCommentSource(permlink: string): Promise<ActionResult<CommentSource>> {
  if (typeof permlink !== "string" || !isPermlink(permlink)) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("contentPreview", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    const source = await getCommentSource(auth.session.account, permlink);
    return source === null ? { success: false, error: "not-found" } : { success: true, data: source };
  } catch (error) {
    log.error(`loadCommentSource failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const authorInputSchema = z.object({
  author: z.string().refine(isAccountName),
  cursor: z.string().min(1).max(ARCHIVE_CURSOR_MAX_LENGTH),
});

/**
 * The next page of one author's comments (their profile's Comments tab), for "Load more".
 * Read-only and public (no session): the same cached pages as the first render.
 */
export async function loadMoreAuthorComments(
  author: string,
  cursor: string,
): Promise<{ success: boolean; error?: string; data?: AuthorCommentPage }> {
  const input = authorInputSchema.safeParse({ author, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getAuthorComments(input.data.author, input.data.cursor) };
  } catch (error) {
    log.error(`loadMoreAuthorComments failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

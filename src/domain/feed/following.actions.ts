"use server";

import { z } from "zod";

import { FEED_CURSOR_MAX_LENGTH, type PostFeedPage } from "@/domain/post/post";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { getFollowingFeed } from "./following.data";

const log = createLogger("following.actions");

const cursorSchema = z.string().min(1).max(FEED_CURSOR_MAX_LENGTH);

/**
 * The next page of the logged-in user's Following feed, for "Load more". Per user: the origin and
 * session are checked first, and the account is always the session's.
 */
export async function loadMoreFollowingPosts(cursor: string): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await getFollowingFeed(input.data);
    if (result.status !== "ok") return { success: false, error: "not-logged-in" };
    if (result.degraded === "refused") return { success: false, error: "unavailable" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreFollowingPosts failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

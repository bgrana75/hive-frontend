"use server";

import { z } from "zod";

import type { PostFeedPage } from "@/domain/post/post";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { FOR_YOU_CURSOR_MAX_LENGTH } from "./for-you";
import { getForYouFeed } from "./for-you.data";

const log = createLogger("for-you.actions");

const cursorSchema = z.string().min(1).max(FOR_YOU_CURSOR_MAX_LENGTH);

/**
 * The next page of the logged-in user's For-you feed, for "Load more". Per user: the origin and
 * session are checked first, and the account is always the session's.
 */
export async function loadMoreForYouPosts(cursor: string): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await getForYouFeed(input.data);
    if (result.status !== "ok") return { success: false, error: "not-logged-in" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreForYouPosts failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

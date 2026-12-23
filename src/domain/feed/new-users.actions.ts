"use server";

import { z } from "zod";

import { FEED_CURSOR_MAX_LENGTH, type PostFeedPage } from "@/domain/post/post";
import { createLogger } from "@/server/logger";

import { NEW_USERS_WINDOWS } from "./new-users";
import { getNewUsersFeed } from "./new-users.data";

const log = createLogger("new-users.actions");

const inputSchema = z.object({ window: z.enum(NEW_USERS_WINDOWS), cursor: z.string().min(1).max(FEED_CURSOR_MAX_LENGTH) });

/** The next page of the New users feed, for "Load more". Read-only and public, like `loadMorePosts`: the same cached pages. */
export async function loadMoreNewUsersPosts(window: string, cursor: string): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = inputSchema.safeParse({ window, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getNewUsersFeed(input.data.window, input.data.cursor) };
  } catch (error) {
    log.error(`loadMoreNewUsersPosts failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

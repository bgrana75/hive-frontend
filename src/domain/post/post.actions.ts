"use server";

import { z } from "zod";

import { createLogger } from "@/server/logger";

import { FEED_CURSOR_MAX_LENGTH, POST_SORTS, type PostFeedPage } from "./post";
import { getPostFeed } from "./post.data";

const log = createLogger("post.actions");

const inputSchema = z.object({ sort: z.enum(POST_SORTS), cursor: z.string().min(1).max(FEED_CURSOR_MAX_LENGTH) });

/**
 * The next page of a public posts feed, for "Load more". Read-only and public (no session): it
 * returns the same cached pages the DAL serves the first render.
 */
export async function loadMorePosts(
  sort: string,
  cursor: string,
): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = inputSchema.safeParse({ sort, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getPostFeed(input.data.sort, input.data.cursor) };
  } catch (error) {
    log.error(`loadMorePosts failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

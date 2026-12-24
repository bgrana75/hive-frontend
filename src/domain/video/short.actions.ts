"use server";

import { z } from "zod";

import { FEED_CURSOR_MAX_LENGTH } from "@/domain/post/post";
import { createLogger } from "@/server/logger";

import type { ShortsPage } from "./short";
import { getShortsFeed } from "./short-feed.data";

const log = createLogger("short.actions");

const cursorSchema = z.string().min(1).max(FEED_CURSOR_MAX_LENGTH);

/**
 * The next page of the Shorts feed, as the first page was: public (cached) logged out, ranked for
 * the reader logged in (the account is always the session's, read by the DAL; never cached).
 */
export async function loadMoreShorts(cursor: string): Promise<{ success: boolean; error?: string; data?: ShortsPage }> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    const result = await getShortsFeed(input.data);
    if (result.status !== "ok") return { success: false, error: "unavailable" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreShorts failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

"use server";

import { z } from "zod";

import type { PostFeedPage } from "@/domain/post/post";
import { authorizeAction } from "@/domain/session/session.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";

import { RECENTLY_SEEN_CURSOR_MAX_LENGTH } from "./recently-seen";
import { getRecentlySeenPage } from "./recently-seen.data";

const log = createLogger("recently-seen.actions");

const cursorSchema = z.string().min(1).max(RECENTLY_SEEN_CURSOR_MAX_LENGTH);

/** The next page of the logged-in user's recently seen posts, for "Load more". Origin and session first. */
export async function loadMoreRecentlySeen(cursor: string): Promise<ActionResult<PostFeedPage>> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await getRecentlySeenPage(input.data);
    if (result.status === "not-logged-in") return { success: false, error: "not-logged-in" };
    if (result.status === "off") return { success: false, error: "off" };
    return { success: true, data: result.page };
  } catch (error) {
    log.error(`loadMoreRecentlySeen failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

"use server";

import { z } from "zod";

import { communityOf, topicOf } from "@/domain/content/content";
import { createLogger } from "@/server/logger";

import { FEED_CURSOR_MAX_LENGTH, POST_SORTS, type PostFeedPage, type PostScope } from "./post";
import { getPostFeed } from "./post.data";

const log = createLogger("post.actions");

/** A feed scope from the browser: names and tags only in their stored form. */
const scopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("community"), name: z.string().refine((name) => communityOf(name) === name) }),
  z.object({ kind: z.literal("topic"), tag: z.string().refine((tag) => topicOf(tag) === tag) }),
]);

const inputSchema = z.object({
  sort: z.enum(POST_SORTS),
  cursor: z.string().min(1).max(FEED_CURSOR_MAX_LENGTH),
  scope: scopeSchema,
});

/**
 * The next page of a public posts feed (home, a community, a topic), for "Load more". Read-only
 * and public (no session): it returns the same cached pages the DAL serves the first render.
 */
export async function loadMorePosts(
  sort: string,
  cursor: string,
  scope: PostScope = { kind: "all" },
): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = inputSchema.safeParse({ sort, cursor, scope });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getPostFeed(input.data.sort, input.data.cursor, input.data.scope) };
  } catch (error) {
    log.error(`loadMorePosts failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

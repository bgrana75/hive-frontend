"use server";

import { z } from "zod";

import { AUTHOR_CURSOR_MAX_LENGTH, communityOf, topicOf } from "@/domain/content/content";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { getSession } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { FEED_CURSOR_MAX_LENGTH, POST_SORTS, type PostFeedPage, type PostScope } from "./post";
import { getAuthorPosts, getPostFeed } from "./post.data";

const log = createLogger("post.actions");

/** A feed scope from the browser: names and tags only in their stored form. */
const scopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("community"), name: z.string().refine((name) => communityOf(name) === name) }),
  z.object({ kind: z.literal("topic"), tag: z.string().refine((tag) => topicOf(tag) === tag) }),
  z.object({ kind: z.literal("author"), name: z.string().refine(isAccountName) }),
]);

const inputSchema = z.object({
  sort: z.enum(POST_SORTS),
  cursor: z.string().min(1).max(Math.max(FEED_CURSOR_MAX_LENGTH, AUTHOR_CURSOR_MAX_LENGTH)),
  scope: scopeSchema,
});

/**
 * The next page of a posts feed (home, a community, a topic, an author's profile), for "Load
 * more". Read-only and public: it returns the same cached pages the DAL serves the first render.
 * On a profile the session only decides whether its owner is reading (they see all their posts).
 */
export async function loadMorePosts(
  sort: string,
  cursor: string,
  scope: PostScope = { kind: "all" },
): Promise<{ success: boolean; error?: string; data?: PostFeedPage }> {
  const input = inputSchema.safeParse({ sort, cursor, scope });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    const { sort, cursor, scope } = input.data;
    if (scope.kind === "author") {
      const own = (await getSession())?.account === scope.name;
      return { success: true, data: await getAuthorPosts(scope.name, cursor, own) };
    }
    return { success: true, data: await getPostFeed(sort, cursor, scope) };
  } catch (error) {
    log.error(`loadMorePosts failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

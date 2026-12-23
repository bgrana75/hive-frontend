"use server";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { getSession } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { LIKED_CURSOR_MAX_LENGTH, type LikedPage } from "./like";
import { getLikedContent } from "./liked.data";

const log = createLogger("liked.actions");

const inputSchema = z.object({
  account: z.string().refine(isAccountName),
  cursor: z.string().min(1).max(LIKED_CURSOR_MAX_LENGTH),
});

/**
 * The next page of what an account liked (its profile's Likes tab), for "Load more". Read-only and
 * public (likes are public on chain); the session only decides whether the account itself is
 * reading (it also sees liked items hidden from others).
 */
export async function loadMoreLiked(account: string, cursor: string): Promise<{ success: boolean; error?: string; data?: LikedPage }> {
  const input = inputSchema.safeParse({ account, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    const own = (await getSession())?.account === input.data.account;
    return { success: true, data: await getLikedContent(input.data.account, input.data.cursor, own) };
  } catch (error) {
    log.error(`loadMoreLiked failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

"use server";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { createLogger } from "@/server/logger";

import { PROFILE_LISTS } from "./profile-tabs";
import { decodeUserListCursor, USER_LIST_CURSOR_MAX_LENGTH, type UserListPage } from "./user";
import { getUserList } from "./user.data";

const log = createLogger("user.actions");

const inputSchema = z.object({
  account: z.string().refine(isAccountName),
  list: z.enum(PROFILE_LISTS),
  cursor: z.string().min(1).max(USER_LIST_CURSOR_MAX_LENGTH),
});

/**
 * The next page of an account's followers or following, for "Load more". Read-only and public (no
 * session): the same cached pages the DAL serves the first render.
 */
export async function loadMoreUsers(
  account: string,
  list: string,
  cursor: string,
): Promise<{ success: boolean; error?: string; data?: UserListPage }> {
  const input = inputSchema.safeParse({ account, list, cursor });
  const decoded = input.success ? decodeUserListCursor(input.data.cursor) : null;
  if (!input.success || !decoded) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getUserList(input.data.account, input.data.list, decoded) };
  } catch (error) {
    log.error(`loadMoreUsers failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

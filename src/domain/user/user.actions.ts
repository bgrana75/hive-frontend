"use server";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";
import { isSameOrigin } from "@/server/request";

import { PROFILE_LISTS } from "./profile-tabs";
import { decodeUserListCursor, USER_LIST_CURSOR_MAX_LENGTH, type AuthorKe, type UserListPage } from "./user";
import { getAuthorKe, getUserList } from "./user.data";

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

/**
 * An account's KE ratio for its reputation badge's popover (`getAuthorKe`, cached an hour per
 * account). Public data, read only when a reader opens a badge: same origin, rate-limited per
 * account, or per IP before login.
 */
export async function loadAuthorKe(account: string): Promise<ActionResult<AuthorKe>> {
  const parsed = z.string().refine(isAccountName).safeParse(account);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    if (!(await hitRequesterRateLimit("authorKe")).allowed) return { success: false, error: "rate-limited" };
    const ke = await getAuthorKe(parsed.data);
    return ke ? { success: true, data: ke } : { success: false, error: "not-found" };
  } catch (error) {
    log.error(`loadAuthorKe failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

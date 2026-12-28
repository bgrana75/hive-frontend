"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { notificationSettingsSchema, parseNotificationCursor, parseNotificationFilter, type NotificationPage, type NotificationSettings } from "./notification";
import { getNotificationState, markRead, readNotificationPage, saveNotificationSettings as storeSettings } from "./notification.data";

/** Server Actions for notifications. Each checks origin and session; the account is always the session's. */

const log = createLogger("notification.actions");

const failed = (error: unknown, what: string): { success: false; error: string } => {
  log.error(`${what} failed: ${error instanceof Error ? error.name : "unknown"}`);
  return { success: false, error: "unavailable" };
};

/** The next page of the list ("Load more"), for the same filter. */
export async function loadMoreNotifications(filter: string, cursor: string): Promise<ActionResult<NotificationPage>> {
  const after = parseNotificationCursor(cursor);
  if (!after) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("viewerState", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    const state = await getNotificationState(account);
    return { success: true, data: await readNotificationPage(account, parseNotificationFilter(filter), after, state) };
  } catch (error) {
    return failed(error, "loadMoreNotifications");
  }
}

/**
 * Marks notifications read up to `upTo` (the newest one the page showed, when it opens) or up to now
 * ("Mark all as read"). The marker only moves forward. The opening path (`upTo` given) is refused
 * quietly when the user turned "mark read when I open them" off, so a page loaded before the change
 * cannot move the marker.
 */
export async function markNotificationsRead(upTo?: string): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("viewerState", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    if (upTo !== undefined && !(await getNotificationState(account)).settings.autoRead) return { success: true, data: undefined };
    await markRead(account, upTo ?? null);
    return { success: true, data: undefined };
  } catch (error) {
    return failed(error, "markNotificationsRead");
  }
}

/** Saves which kinds show in "All" and count as unread, and whether opening marks read (/settings). */
export async function saveNotificationSettings(input: NotificationSettings): Promise<ActionResult> {
  const parsed = notificationSettingsSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("postingRecord", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    await storeSettings(account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    return failed(error, "saveNotificationSettings");
  }
}

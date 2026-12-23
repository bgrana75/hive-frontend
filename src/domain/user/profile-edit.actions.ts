"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { profileDigestSchema, type EditableProfile } from "./profile-edit";
import { getEditableProfile, syncUpdatedProfile } from "./profile-edit.data";

/**
 * The profile editor's Server Actions. The update itself goes through the one posting switch
 * (`submitPostingAction(session, "updateProfile", …)`); these only read. The account is always the
 * session's.
 */

const log = createLogger("profile-edit.actions");

/** The session account's profile as the chain has it now: read right before an update is built. */
export async function readEditableProfile(): Promise<ActionResult<EditableProfile>> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("profileEditRead", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    const profile = await getEditableProfile(auth.session.account);
    return profile ? { success: true, data: profile } : { success: false, error: "unavailable" };
  } catch (error) {
    log.error(`readEditableProfile failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/**
 * Whether Hive's database has the update whose written metadata hashes to `digest` (then the
 * cached profile is expired). Asked every few seconds by the editor after saving; rate-limited.
 */
export async function checkProfileUpdated(digest: string): Promise<ActionResult<{ updated: boolean }>> {
  if (!profileDigestSchema.safeParse(digest).success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("profileUpdateCheck", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: { updated: await syncUpdatedProfile(auth.session.account, digest) } };
  } catch (error) {
    log.error(`checkProfileUpdated failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

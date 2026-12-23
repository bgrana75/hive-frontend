"use server";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { contentPreferencesUpdateSchema } from "./content-preference";
import { saveContentPreferences as storeContentPreferences } from "./content-preference.data";

const log = createLogger("content-preference.actions");

/** Settings → Content and Language, for the session's own account: origin and session first, rate-limited. Changes only the choices given. */
export async function saveContentPreferences(input: unknown): Promise<ActionResult> {
  const parsed = contentPreferencesUpdateSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("contentPreferences", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    await storeContentPreferences(account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`saveContentPreferences failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "failed" };
  }
}

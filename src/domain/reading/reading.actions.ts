"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { clearReadingHistory, setPersonalise } from "./reading.data";

const log = createLogger("reading.actions");

/**
 * Settings → Privacy, for the logged-in user's own account: turn personalisation (reading signals and
 * the personal For-you feed) on or off, and clear the reading history. Origin and session first;
 * the account is always the session's; rate-limited. Nothing about the account is logged.
 */

export async function savePersonalisation(input: unknown): Promise<ActionResult> {
  const parsed = z.boolean().safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("readingPrivacy", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    await setPersonalise(account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`savePersonalisation failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "failed" };
  }
}

export async function clearMyReadingHistory(): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("readingPrivacy", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    await clearReadingHistory(account);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`clearMyReadingHistory failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "failed" };
  }
}

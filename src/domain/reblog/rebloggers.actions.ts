"use server";

import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";
import { isSameOrigin } from "@/server/request";

import { rebloggersQuerySchema, type RebloggersPage, type RebloggersQuery } from "./reblog";
import { getRebloggers } from "./rebloggers.data";

const log = createLogger("rebloggers.actions");

export interface RebloggersResult extends RebloggersPage {
  /** The server's time, the reference for "5m ago". */
  asOf: string;
}

/**
 * One page of a post's rebloggers (the list behind the Reblog control's count), newest first.
 * Public: no session needed; the origin is checked and pages are rate-limited per account, or per IP.
 */
export async function loadRebloggers(input: RebloggersQuery): Promise<ActionResult<RebloggersResult>> {
  const parsed = rebloggersQuerySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  const { author, permlink, cursor } = parsed.data;
  try {
    if (!(await hitRequesterRateLimit("rebloggers")).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: { ...(await getRebloggers(author, permlink, cursor)), asOf: new Date().toISOString() } };
  } catch (error) {
    log.error(`loadRebloggers failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

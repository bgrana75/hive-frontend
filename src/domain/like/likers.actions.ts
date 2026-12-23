"use server";

import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { isSameOrigin } from "@/server/request";
import { createLogger } from "@/server/logger";

import { likersQuerySchema, type LikersPage, type LikersQuery } from "./like";
import { getLikers } from "./likers.data";

const log = createLogger("likers.actions");

export interface LikersResult extends LikersPage {
  /** The server's time, the reference for "5m ago". */
  asOf: string;
}

/**
 * One page of an item's likers (the list behind the heart's count), newest first. Public: no
 * session needed; the origin is checked and pages are rate-limited per account, or per IP.
 */
export async function loadLikers(input: LikersQuery): Promise<ActionResult<LikersResult>> {
  const parsed = likersQuerySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  const { author, permlink, cursor } = parsed.data;
  try {
    if (!(await hitRequesterRateLimit("likers")).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: { ...(await getLikers(author, permlink, cursor)), asOf: new Date().toISOString() } };
  } catch (error) {
    log.error(`loadLikers failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

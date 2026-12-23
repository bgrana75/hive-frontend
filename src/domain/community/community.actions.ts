"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { getSession } from "@/domain/session/session.data";
import { clientIp, isSameOrigin } from "@/server/request";
import { createLogger } from "@/server/logger";

import { COMMUNITY_PICKER_LIMIT, directoryQuery, DIRECTORY_QUERY_MAX_LENGTH, type CommunitySummary } from "./community";
import { getCommunityDirectory } from "./community.data";

const log = createLogger("community.actions");

const querySchema = z.string().max(DIRECTORY_QUERY_MAX_LENGTH * 2);

/**
 * Communities matching a typed query, for the composer's picker: the directory's search (same
 * filter, order and NSFW rule), first `COMMUNITY_PICKER_LIMIT`. Public data: same origin only,
 * rate-limited per account, or per IP before login (as the composer's preview).
 */
export async function findCommunities(query: string): Promise<ActionResult<CommunitySummary[]>> {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    const session = await getSession();
    const subject = session ? `account:${session.account}` : `ip:${await clientIp()}`;
    if (!(await hitRateLimit("communitySearch", subject)).allowed) return { success: false, error: "rate-limited" };
    const { communities } = await getCommunityDirectory(directoryQuery(parsed.data), 1, COMMUNITY_PICKER_LIMIT);
    return { success: true, data: communities.map(({ name, title, url, avatarUrl, subscribers }) => ({ name, title, url, avatarUrl, subscribers })) };
  } catch (error) {
    log.error(`findCommunities failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

"use server";

import { z } from "zod";

import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { isSameOrigin } from "@/server/request";
import { createLogger } from "@/server/logger";

import { isCommunityName } from "@/domain/content/hive-identifiers";

import {
  COMMUNITY_PICKER_LIMIT,
  directoryQuery,
  DIRECTORY_QUERY_MAX_LENGTH,
  MAX_ACCOUNT_COMMUNITIES,
  type CommunityDetail,
  type CommunitySummary,
} from "./community";
import { getCommunityDetails, getCommunityDirectory } from "./community.data";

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
    if (!(await hitRequesterRateLimit("communitySearch")).allowed) return { success: false, error: "rate-limited" };
    const { communities } = await getCommunityDirectory(directoryQuery(parsed.data), 1, COMMUNITY_PICKER_LIMIT);
    return { success: true, data: communities.map(({ name, title, url, avatarUrl, subscribers }) => ({ name, title, url, avatarUrl, subscribers })) };
  } catch (error) {
    log.error(`findCommunities failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const namesSchema = z.array(z.string().refine(isCommunityName)).max(MAX_ACCOUNT_COMMUNITIES);

/**
 * The mirror's details of the communities named (a profile's Communities tab whose subscriptions the
 * reader's browser read, docs/HAFSQL_NOTES.md §20). Our database only, by primary key; public data:
 * same origin only, rate-limited per requester like the picker.
 */
export async function communityDetailsFor(names: string[]): Promise<ActionResult<CommunityDetail[]>> {
  const parsed = namesSchema.safeParse(names);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    if (!(await hitRequesterRateLimit("communitySearch")).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: await getCommunityDetails(parsed.data) };
  } catch (error) {
    log.error(`communityDetailsFor failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

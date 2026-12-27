"use server";

import { z } from "zod";

import { ARCHIVE_CURSOR_MAX_LENGTH } from "@/domain/content/content";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { getSession } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { parseSnapFilter, SNAP_CURSOR_MAX_LENGTH, type SnapTimelinePage } from "./snap";
import { getAuthorSnaps, getSnapTimeline } from "./snap.data";

const log = createLogger("snap.actions");

const cursorSchema = z.string().min(1).max(SNAP_CURSOR_MAX_LENGTH);
const authorInputSchema = z.object({ cursor: z.string().min(1).max(ARCHIVE_CURSOR_MAX_LENGTH), author: z.string().refine(isAccountName) });

const timelineInputSchema = z.object({ cursor: cursorSchema.nullable(), hideAutomated: z.boolean() });

/**
 * A page of the public snaps timeline, for "Load more" (after `cursor`), or its first page again
 * (`cursor` null) for a viewer who turned "Hide automated comments and snaps" off, under the page's
 * filter (its URL values, `snapFilterParams`; unknown values are dropped). `hideAutomated` picks
 * one of the timeline's two public variants: automated accounts' snaps are public chain content,
 * so no session is needed. Read-only; the same cached pages the DAL serves the first render.
 */
export async function loadMoreSnaps(
  cursor: string | null,
  filter: { app?: string; community?: string } = {},
  hideAutomated = true,
): Promise<{ success: boolean; error?: string; data?: SnapTimelinePage }> {
  const input = timelineInputSchema.safeParse({ cursor, hideAutomated });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getSnapTimeline(input.data.cursor, parseSnapFilter(filter ?? {}), input.data.hideAutomated) };
  } catch (error) {
    log.error(`loadMoreSnaps failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

/**
 * The next page of one author's snaps (their profile's Snaps tab), for "Load more". Read-only and
 * public; the session only decides whether the profile's owner is reading (they see all their snaps).
 */
export async function loadMoreAuthorSnaps(
  author: string,
  cursor: string,
): Promise<{ success: boolean; error?: string; data?: SnapTimelinePage }> {
  const input = authorInputSchema.safeParse({ author, cursor });
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    const own = (await getSession())?.account === input.data.author;
    return { success: true, data: await getAuthorSnaps(input.data.author, input.data.cursor, own) };
  } catch (error) {
    log.error(`loadMoreAuthorSnaps failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

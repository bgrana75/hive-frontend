"use server";

import { z } from "zod";

import { createLogger } from "@/server/logger";

import { SNAP_CURSOR_MAX_LENGTH, type SnapTimelinePage } from "./snap";
import { getSnapTimeline } from "./snap.data";

const log = createLogger("snap.actions");

const cursorSchema = z.string().min(1).max(SNAP_CURSOR_MAX_LENGTH);

/**
 * The next page of the public snaps timeline, for "Load more". Read-only and public (no session):
 * it returns the same cached pages the DAL serves the first render.
 */
export async function loadMoreSnaps(cursor: string): Promise<{ success: boolean; error?: string; data?: SnapTimelinePage }> {
  const input = cursorSchema.safeParse(cursor);
  if (!input.success) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getSnapTimeline(input.data) };
  } catch (error) {
    log.error(`loadMoreSnaps failed: ${error instanceof Error ? error.message : String(error)}`);
    return { success: false, error: "unavailable" };
  }
}

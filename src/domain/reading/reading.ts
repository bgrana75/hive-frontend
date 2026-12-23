import { z } from "zod";

import { contentTargetSchema } from "@/domain/content/content";
import { READING } from "@/domain/interest-profile/interest-profile";

/**
 * Reading signals (docs/RECOMMENDER.md §2–§3, §12): what a logged-in reader's browser reports about
 * posts, for their own "For you" feed. Pure; runs on the server and in the browser. The DAL is
 * `reading.data.ts`, the endpoint `/api/reading/events`, the browser side
 * src/components/reading/reading-queue.ts.
 *
 * Personal data (CLAUDE.md §8): stored off-chain, tied to the account, never shown to anyone else,
 * never logged; only with a session and while the account's personalisation is on; raw events are
 * deleted after READING_EVENT_RETENTION_DAYS.
 *
 * - `impression`: a post card was at least IMPRESSION.minVisibleShare on screen for
 *   IMPRESSION.minVisibleMs (once per card per page view);
 * - `open`: the post's page was opened (once per page view);
 * - `dwell`: focused, visible reading time on the post's page since the last report (tab visible,
 *   window focused, the post on screen), at most READING.maxDwellMs per report.
 */

export const READING_EVENT_KINDS = ["impression", "open", "dwell"] as const;
export type ReadingEventKind = (typeof READING_EVENT_KINDS)[number];

/** When a card counts as seen. */
export const IMPRESSION = { minVisibleShare: 0.5, minVisibleMs: 1_000 } as const;

/** Raw events are deleted after this many days (the ingest's retention stream); the profile keeps the aggregate. */
export const READING_EVENT_RETENTION_DAYS = 90;

/** Most events per report (a fast scroll through a long feed fits in one or two). */
export const MAX_READING_EVENTS = 50;
/** Longest request body accepted, bytes (50 events of the longest keys fit well under it). */
export const MAX_READING_BODY_BYTES = 16_384;

/** How the browser batches: send after this long, or at once when this many are waiting. */
export const READING_BATCH = { delayMs: 10_000, maxEvents: 20 } as const;

export const readingEventSchema = z.discriminatedUnion("kind", [
  contentTargetSchema.extend({ kind: z.literal("impression") }),
  contentTargetSchema.extend({ kind: z.literal("open") }),
  contentTargetSchema.extend({ kind: z.literal("dwell"), ms: z.number().int().positive().max(READING.maxDwellMs) }),
]);
export type ReadingEvent = z.infer<typeof readingEventSchema>;

export const readingReportSchema = z.object({ events: z.array(readingEventSchema).min(1).max(MAX_READING_EVENTS) });
export type ReadingReport = z.infer<typeof readingReportSchema>;

/** What the endpoint answers: `stored`, or `off` (personalisation is off: nothing stored; the browser stops sending). */
export type ReadingReportResult =
  | { status: "stored"; count: number }
  | { status: "off" }
  | { status: "forbidden" | "not-logged-in" | "rate-limited" | "invalid" | "unavailable" };

/**
 * The events worth storing from one report: impressions and opens once per post, dwell summed per
 * post and capped at READING.maxDwellMs. Order kept by first appearance.
 */
export function compactReport(events: readonly ReadingEvent[]): ReadingEvent[] {
  const out = new Map<string, ReadingEvent>();
  for (const event of events) {
    const key = `${event.kind}:${event.author}/${event.permlink}`;
    const known = out.get(key);
    if (!known) out.set(key, event);
    else if (known.kind === "dwell" && event.kind === "dwell") {
      out.set(key, { ...known, ms: Math.min(READING.maxDwellMs, known.ms + event.ms) });
    }
  }
  return [...out.values()];
}

/** Whether a report says anything the profile is built from beyond impressions (opens, reading). */
export const changesProfile = (events: readonly ReadingEvent[]) => events.some((event) => event.kind !== "impression");

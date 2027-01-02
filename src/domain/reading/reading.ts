import { z } from "zod";

import { contentTargetSchema, MAX_IMAGES } from "@/domain/content/content";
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
 *   window focused, the post on screen), at most READING.maxDwellMs per report;
 * - `gallery`: the reader browsed a feed card's pictures without opening the post: `picture` is the
 *   furthest one reached (1-based, so at least 2), sent once when that card's browsing ends (it
 *   leaves the screen, the page is hidden or left), not once per arrow.
 *
 * An impression also says which list showed the card (`source`, FEED_SOURCES): for the measurement
 * report only, never read by ranking, the profile or the seen rules.
 *
 * The table's one number column (`reading_event.dwell_ms`, Prisma `value`) holds dwell's `ms` and
 * gallery's `picture` (`storedValueOf`); every query reads it by kind.
 */

export const READING_EVENT_KINDS = ["impression", "open", "dwell", "gallery"] as const;
export type ReadingEventKind = (typeof READING_EVENT_KINDS)[number];

/**
 * Which list showed a card (the `source` of an impression, `reading_event.source`): the ONE list of
 * surfaces that render feed cards. Set once where the list is rendered (`FeedSourceProvider`,
 * src/components/reading/feed-source.tsx; `feedSourceOf` for the posts feeds) and read only by the
 * measurement report (src/domain/feed/feed-measurement.ts). `other` is the fallback.
 */
export const FEED_SOURCES = [
  "hot",
  "new",
  "following",
  "for-you",
  "new-users",
  "community",
  "topic",
  "profile",
  "search",
  "videos",
  "shorts",
  "more-videos",
  "saved",
  "recently-seen",
  "other",
] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];
export const feedSourceSchema = z.enum(FEED_SOURCES);

/** A source from an untrusted value (a browser's report): anything not in FEED_SOURCES is `other`. */
export const toFeedSource = (value: unknown): FeedSource => {
  const parsed = feedSourceSchema.safeParse(value);
  return parsed.success ? parsed.data : "other";
};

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
  // `source`: which list showed it; any value is accepted and an unknown one stored as `other` (storedSourceOf).
  contentTargetSchema.extend({ kind: z.literal("impression"), source: z.unknown().transform(toFeedSource).optional() }),
  contentTargetSchema.extend({ kind: z.literal("open") }),
  contentTargetSchema.extend({ kind: z.literal("dwell"), ms: z.number().int().positive().max(READING.maxDwellMs) }),
  contentTargetSchema.extend({ kind: z.literal("gallery"), picture: z.number().int().min(2).max(MAX_IMAGES) }),
]);
export type ReadingEvent = z.infer<typeof readingEventSchema>;

export const readingReportSchema = z.object({ events: z.array(readingEventSchema).min(1).max(MAX_READING_EVENTS) });
export type ReadingReport = z.infer<typeof readingReportSchema>;

/** What the endpoint answers: `stored`, or `off` (personalisation is off: nothing stored; the browser stops sending). */
export type ReadingReportResult =
  | { status: "stored"; count: number }
  | { status: "off" }
  | { status: "forbidden" | "not-logged-in" | "rate-limited" | "invalid" | "unavailable" };

/** The number an event stores (`reading_event.dwell_ms`): dwell's milliseconds, gallery's furthest picture; null otherwise. */
export function storedValueOf(event: ReadingEvent): number | null {
  if (event.kind === "dwell") return event.ms;
  if (event.kind === "gallery") return event.picture;
  return null;
}

/** The list an event stores (`reading_event.source`): an impression's source (`other` when it sent none); null for other kinds. */
export function storedSourceOf(event: ReadingEvent): FeedSource | null {
  return event.kind === "impression" ? (event.source ?? "other") : null;
}

/**
 * The events worth storing from one report: impressions (the first one's source kept) and opens once per post, dwell summed per
 * post and capped at READING.maxDwellMs, a gallery once per post at its furthest picture. Order
 * kept by first appearance.
 */
export function compactReport(events: readonly ReadingEvent[]): ReadingEvent[] {
  const out = new Map<string, ReadingEvent>();
  for (const event of events) {
    const key = `${event.kind}:${event.author}/${event.permlink}`;
    const known = out.get(key);
    if (!known) out.set(key, event);
    else if (known.kind === "dwell" && event.kind === "dwell") {
      out.set(key, { ...known, ms: Math.min(READING.maxDwellMs, known.ms + event.ms) });
    } else if (known.kind === "gallery" && event.kind === "gallery" && event.picture > known.picture) {
      out.set(key, { ...known, picture: event.picture });
    }
  }
  return [...out.values()];
}

/** Whether a report says anything the profile is built from beyond impressions (opens, reading, pictures browsed). */
export const changesProfile = (events: readonly ReadingEvent[]) => events.some((event) => event.kind !== "impression");

/**
 * The browser's note of the posts it showed last (For you's fresh-on-reload, docs/RECOMMENDER.md
 * "Fresh on reload"): impressions are sent in batches every READING_BATCH.delayMs and on page hide,
 * so a quick reload can reach the server before the last ones are stored. The queue therefore also
 * keeps the mirror ids of the last cards it reported in a short-lived first-party cookie, which the
 * reload request carries; the For-you DAL counts them as shown at the list's clock. Only while
 * events are collected (logged in, personalisation on); cleared on logout. Ids only, no account.
 */
export const JUST_SHOWN = {
  /** The cookie's name (not HttpOnly: the browser writes it). */
  cookie: "just-shown",
  /** Kept this long after the last card was shown: longer than one batch plus its delivery. */
  maxAgeSeconds: 120,
  /** At most this many ids, the newest (FOR_YOU.seen.maxJustShown reads as many). */
  maxIds: 30,
} as const;

/** The cookie value for these ids (newest last), keeping the newest JUST_SHOWN.maxIds. */
export function justShownValue(ids: readonly number[]): string {
  return ids.slice(-JUST_SHOWN.maxIds).join(".");
}

/** The ids in a cookie value: positive integers only, at most JUST_SHOWN.maxIds, no repeats; anything else is dropped. */
export function parseJustShown(value: string | null | undefined): number[] {
  if (!value) return [];
  const ids = value
    .split(".")
    .slice(-JUST_SHOWN.maxIds)
    .map((part) => (/^\d{1,12}$/.test(part) ? Number(part) : 0))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  return [...new Set(ids)];
}

/** The ids with `id` added as the newest (moved to the end when already there), bounded. */
export function withJustShown(ids: readonly number[], id: number): number[] {
  return [...ids.filter((known) => known !== id), id].slice(-JUST_SHOWN.maxIds);
}

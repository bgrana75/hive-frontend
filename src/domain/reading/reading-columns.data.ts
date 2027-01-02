import "server-only";

import { READING } from "@/domain/interest-profile/interest-profile";
import { Prisma } from "@/generated/prisma/client";

/**
 * The ONE reading of `reading_event` rows per post, for queries that group them (alias `e`): what
 * each kind means in SQL, so the interest profile and the read stats agree. The number column
 * `dwell_ms` (Prisma `value`) holds dwell's milliseconds and gallery's furthest picture
 * (`storedValueOf` in reading.ts), so it is always read by kind. Its own module: reading.data.ts
 * imports the profile's DAL, which reads these.
 */
export const READING_COLUMNS = {
  /** Whether the post's page was opened (an open or reading time; browsing a card's pictures is not opening it). */
  opened: Prisma.sql`bool_or(e.kind IN ('open', 'dwell'))`,
  /** Total reported reading time, milliseconds (uncapped: callers cap it). */
  dwellMs: Prisma.sql`COALESCE(sum(e.dwell_ms) FILTER (WHERE e.kind = 'dwell'), 0)`,
  /** The furthest picture reached in the card's gallery, 0 when not browsed. */
  galleryPicture: Prisma.sql`COALESCE(max(e.dwell_ms) FILTER (WHERE e.kind = 'gallery'), 0)`,
  /**
   * The list that first showed the post in the group (the earliest impression's `source`, FEED_SOURCES;
   * 'unknown' for impressions stored before the column). The measurement report only: no ranking,
   * profile or seen rule reads it.
   */
  firstSource: Prisma.sql`(array_agg(COALESCE(e.source, 'unknown') ORDER BY e.created_at, e.id) FILTER (WHERE e.kind = 'impression'))[1]`,
} as const;

/**
 * Reading completion in SQL: the twin of `readingCompletion` / `completionBaseMs`
 * (interest-profile.ts), built from the same READING constants, so the read stats (and the feed
 * report) measure a read exactly as the interest profile does: dwell (capped at READING.maxDwellMs) ÷
 * max(READING.minExpectedMs, words ÷ wpm + seconds per image), capped at 1; NULL when the post has no
 * length (no words, no images), so sums and averages skip it. Every number is bound with an explicit
 * cast (60,000 ÷ 230 ms per word is not an integer).
 */
export const READING_SQL = {
  completion(dwellMs: Prisma.Sql, wordCount: Prisma.Sql, imageCount: Prisma.Sql): Prisma.Sql {
    const expected = Prisma.sql`(GREATEST(0, ${wordCount}) * ${60_000 / READING.wordsPerMinute}::float8 + GREATEST(0, ${imageCount}) * ${READING.secondsPerImage * 1_000}::float8)`;
    return Prisma.sql`CASE WHEN ${expected} > 0
      THEN LEAST(1, LEAST(${dwellMs}, ${READING.maxDwellMs}::float8) / GREATEST(${READING.minExpectedMs}::float8, ${expected})) END`;
  },
} as const;

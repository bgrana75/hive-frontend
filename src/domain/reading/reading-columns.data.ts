import "server-only";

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
} as const;

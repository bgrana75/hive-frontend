import { z } from "zod";

import { fromBase64Url, toBase64Url } from "@/lib/base64url";

/**
 * "Recently seen" (the account menu's page): the posts that were on the reader's screen lately,
 * from their own impressions (`reading_event`, reading.ts), newest sighting first, each post once.
 * Private: only the reader sees it, only while personalisation is on, and "Clear my reading
 * history" empties it. Pure; the DAL is `recently-seen.data.ts`, Load more `recently-seen.actions.ts`.
 */
export const RECENTLY_SEEN = {
  /** How far back the page looks (the For-you candidate window: older posts are rarely still in a feed). */
  days: 7,
  /** Posts per page. */
  pageSize: 20,
} as const;

/**
 * Where the page stands: the list's clock (sightings after it are not counted, so posts shown while
 * scrolling this page do not jump above the cursor and get skipped) and the last post listed, by its
 * last sighting and key.
 */
const recentlySeenCursorSchema = z.object({
  asOf: z.iso.datetime(),
  shownAt: z.iso.datetime(),
  author: z.string().max(16),
  permlink: z.string().max(256),
});
export type RecentlySeenCursor = z.infer<typeof recentlySeenCursorSchema>;

export const RECENTLY_SEEN_CURSOR_MAX_LENGTH = 512;

export const encodeRecentlySeenCursor = (cursor: RecentlySeenCursor) => toBase64Url(JSON.stringify(cursor));

export function decodeRecentlySeenCursor(value: string | null | undefined): RecentlySeenCursor | null {
  if (!value || value.length > RECENTLY_SEEN_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = recentlySeenCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The oldest sighting the page lists, for a list read at `asOf`. */
export const recentlySeenSince = (asOf: Date) => new Date(asOf.getTime() - RECENTLY_SEEN.days * 86_400_000);

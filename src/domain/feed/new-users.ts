import { z } from "zod";

// Relative imports only: src/config/routes.ts imports this module, and next.config loads routes.ts
// without the "@/" alias.
import { fromBase64Url, toBase64Url } from "../../lib/base64url";
import { CAPS, capPage, type CapCursor, type CapKey, type CappedPage, type Ranked } from "./feed";

/**
 * "New users" (docs/RECOMMENDER.md §12): the home feed's tab of posts by accounts created within the
 * last 1, 3 or 6 months, newest post first. Public and the same for everyone. Pure; the DAL is
 * `new-users.data.ts`. Every rule beyond the public-post rule is a named constant here.
 */

/** The account-age windows, as they appear in the URL (`?sort=new-users&joined=3m`). The first is the default. */
export const NEW_USERS_WINDOWS = ["1m", "3m", "6m"] as const;
export type NewUsersWindow = (typeof NEW_USERS_WINDOWS)[number];

const WINDOW_MONTHS: Record<NewUsersWindow, number> = { "1m": 1, "3m": 3, "6m": 6 };

export const isNewUsersWindow = (value: unknown): value is NewUsersWindow =>
  typeof value === "string" && (NEW_USERS_WINDOWS as readonly string[]).includes(value);

/** A window from an untrusted value (a search param); anything unknown is the default. */
export const parseNewUsersWindow = (value: unknown): NewUsersWindow => (isNewUsersWindow(value) ? value : NEW_USERS_WINDOWS[0]);

/**
 * The earliest account creation time a window accepts at `asOf`: the same day and time `n` calendar
 * months earlier (UTC), the day clamped to the end of a shorter month (31 May − 3 months = 28/29 Feb).
 * An account created exactly then is in.
 */
export function newUsersSince(window: NewUsersWindow, asOf: Date): Date {
  const months = WINDOW_MONTHS[window];
  const year = asOf.getUTCFullYear();
  const month = asOf.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const since = new Date(asOf.getTime());
  since.setUTCFullYear(year, month, Math.min(asOf.getUTCDate(), lastDay));
  return since;
}

/** Whether an account created at `createdAt` is in the window at `asOf`. */
export const isInNewUsersWindow = (window: NewUsersWindow, createdAt: Date, asOf: Date) =>
  createdAt.getTime() >= newUsersSince(window, asOf).getTime();

export const NEW_USERS = {
  /**
   * A post with fewer words than this AND no image is left out: an empty shell says nothing about
   * its author (measured 2026-12-23: 3.8 % of the 1-month window). Image posts and short
   * introductions stay.
   */
  minWordsWithoutImage: 10,
} as const;

// ---------------------------------------------------------------------------------------------
// Order and caps

/** A candidate: its key for the caps and when it was posted. */
export interface NewUsersCandidate extends CapKey {
  id: number;
  /** Epoch milliseconds. */
  createdAt: number;
}

/**
 * Newest post first (newer id first on ties). The per-author cap applies (CAPS.perAuthor in any
 * CAPS.window), so one prolific newcomer cannot fill the page; the per-community cap does not
 * (newcomers often start in the same welcome communities, which would push most of them down).
 */
export function newUsersPage(candidates: readonly NewUsersCandidate[], cursor: CapCursor, count: number): CappedPage {
  const ranked: Ranked[] = candidates.map(({ id, createdAt }) => ({ id, score: createdAt })).sort((a, b) => b.score - a.score || b.id - a.id);
  const keys = new Map(candidates.map(({ id, author }) => [id, { author, community: null }]));
  return capPage(ranked, keys, cursor, count);
}

// ---------------------------------------------------------------------------------------------
// The cursor: the keyset of the last post consumed, the cap state, and the window it belongs to.

const idList = (max: number) => z.array(z.number().int()).max(max).default([]);

const newUsersCursorSchema = z.object({
  sort: z.literal("new-users"),
  window: z.enum(NEW_USERS_WINDOWS),
  score: z.number().nonnegative(),
  id: z.number().int(),
  deferred: idList(CAPS.maxDeferred),
  recent: idList(CAPS.window - 1),
});

/** Longest cursor accepted (as the other feeds: FEED_CURSOR_MAX_LENGTH in post.ts). */
const MAX_CURSOR_LENGTH = 2_048;

export function encodeNewUsersCursor(window: NewUsersWindow, cursor: CapCursor): string | null {
  if (!cursor.after) return null;
  return toBase64Url(JSON.stringify({ sort: "new-users", window, ...cursor.after, deferred: cursor.deferred, recent: cursor.recent }));
}

/** The cap state to continue from, or null for anything malformed or from another window (= first page). */
export function decodeNewUsersCursor(window: NewUsersWindow, value: string | null | undefined): CapCursor | null {
  if (!value || value.length > MAX_CURSOR_LENGTH) return null;
  try {
    const parsed = newUsersCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    if (!parsed.success || parsed.data.window !== window) return null;
    const { score, id, deferred, recent } = parsed.data;
    return { after: { score, id }, deferred, recent };
  } catch {
    return null;
  }
}

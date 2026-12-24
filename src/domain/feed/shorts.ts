import { EMPTY_PROFILE } from "@/domain/interest-profile/interest-profile";

import type { CapKey } from "./feed";
import {
  affinityOf,
  explainForYou,
  forYouPage,
  rankForYou,
  type Affinity,
  type ForYouBreakdown,
  type ForYouCandidate,
  type ForYouCursorState,
  type ForYouPagerPage,
  type ForYouRanking,
  type ForYouViewer,
  type SeenStats,
} from "./for-you";

/**
 * The Shorts ranking (docs/RECOMMENDER.md "Shorts"). Pure and deterministic for given inputs; the
 * DAL is src/domain/video/short.data.ts (public) and short-feed.data.ts (per user).
 *
 * Ours, never 3Speak's: its `/shortssorted` order is 70 % reward-weighted, so we take its candidates
 * newest first (`chrono=1`) and order them with the same building blocks as Hot and For you:
 *
 *   score     = interest × hot × seen                              (For you's formula, unchanged)
 *   hot       = quality × penalty × freshness                      (Hot, src/domain/feed/feed.ts)
 *   quality   = 1 + ln(1 + 3·likes + 3·engaged repliers + 1·one-liner repliers)   (our likes, our reply stats)
 *   penalty   = series / templated ×0.5, automated author ×0.3, chat room ×0.6   (the same penalties)
 *   freshness = 0.5 ^ (age_hours / SHORTS.halfLifeHours)          (faster than posts' 36 h)
 *   interest  = 1 for a logged-out reader or a thin profile; the reader's interest profile and follows otherwise
 *   seen      = 0.7 ^ (times shown and not watched); watched ones (any watch time) are left out
 *
 * No payout term and no Hive vote count, anywhere. Then For you's pager: every 8th slot is exploration
 * (the best well-received short that matches nothing in the profile) and the per-author cap (2 in any
 * 20); there is no per-community cap (shorts sit in a few containers and communities, so it would cap
 * the whole feed). Left out: the reader's own shorts and muted authors (own mutes and followed mute lists).
 */

export const SHORTS = {
  /**
   * Freshness halves every this many hours. About 25 shorts are published a day (2026-12-24), so a
   * day's worth is one sitting: a day-old short counts half as much as a new one, a 3-day-old one an
   * eighth. Posts use 36 h.
   */
  halfLifeHours: 24,
} as const;

/** A Shorts candidate: Hot's inputs and tags (For you's candidate) from our mirror. */
export type ShortCandidate = ForYouCandidate;

/** The ranking with the Shorts freshness. Logged out: `affinity` is PUBLIC_AFFINITY and `seen` empty. */
export function rankShorts(
  candidates: readonly ShortCandidate[],
  affinity: Affinity,
  seen: ReadonlyMap<number, SeenStats>,
  viewer: ForYouViewer,
  asOf: Date,
): ForYouRanking {
  return rankForYou(candidates, affinity, seen, viewer, asOf, { halfLifeHours: SHORTS.halfLifeHours });
}

/** One short's score with its parts (`pnpm feed:report --shorts`). */
export const explainShort = (candidate: ShortCandidate, affinity: Affinity, seen: SeenStats | undefined, viewer: ForYouViewer, asOf: Date): ForYouBreakdown =>
  explainForYou(candidate, affinity, seen, viewer, asOf, { halfLifeHours: SHORTS.halfLifeHours });

/** What the per-author cap counts a short against: its author only (no community cap). */
export const shortCapKeys = (candidates: readonly ShortCandidate[]): Map<number, CapKey> =>
  new Map(candidates.map(({ id, author }) => [id, { author, community: null }]));

/** The next `count` shorts after `cursor`: exploration slots and the per-author cap, For you's pager unchanged. */
export function shortsPage(ranking: ForYouRanking, candidates: readonly ShortCandidate[], cursor: ForYouCursorState, count: number): ForYouPagerPage {
  return forYouPage(ranking, shortCapKeys(candidates), cursor, count);
}

/** The viewer of a logged-out request: nobody, muting nobody. */
export const ANONYMOUS_VIEWER: ForYouViewer = { account: "", muted: new Set() };

/** No profile: interest is 1 for every short, so the order is Hot's (with the Shorts freshness). */
export const PUBLIC_AFFINITY: Affinity = affinityOf(EMPTY_PROFILE);

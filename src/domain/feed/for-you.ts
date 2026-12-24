import { z } from "zod";

import type { InterestProfile } from "@/domain/interest-profile/interest-profile";
import { FEED_CURSOR_MAX_LENGTH, type PostFeedPage } from "@/domain/post/post";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

import {
  CAPS,
  capPage,
  explainHot,
  rankedAfter,
  type CapKey,
  type HotBreakdown,
  type HotInputs,
  type Ranked,
} from "./feed";

/**
 * "For you" (docs/RECOMMENDER.md §6–§7, §12): the logged-in user's posts feed, ranked by what they
 * are interested in. Pure and deterministic for given inputs; the DAL is `for-you.data.ts`.
 *
 *   score = interest × hot × seen
 *   hot      = the public Hot score (quality × penalty × freshness, src/domain/feed/feed.ts):
 *              interest-free, never payout or votes
 *   interest = 1 + confidence × (FOR_YOU.topicWeight × topic_match + FOR_YOU.authorWeight × author_match)
 *   seen     = FOR_YOU.seen.demotion ^ (times shown without being opened)
 *
 * Matches are 0–1: the post's affinity divided by the profile's strongest one (topic = the best of
 * its community and its tags). Confidence grows with the number of signals, so a thin profile bends
 * Hot only a little. Every FOR_YOU.exploration.every-th slot shows the best well-received post that
 * matches nothing in the profile, so the feed does not narrow into a bubble. The public caps apply
 * (`capPage`, unchanged). Left out: the viewer's own posts, muted authors, posts they opened, posts
 * shown FOR_YOU.seen.dropAfter times without being opened.
 *
 * EVERY weight and threshold of the feed is a named constant here or in feed.ts / interest-profile.ts.
 */

// ---------------------------------------------------------------------------------------------
// Tuning

export const FOR_YOU = {
  /** RECOMMENDER §6: topic affinity weighs 1.0, author affinity 0.6. */
  topicWeight: 1,
  authorWeight: 0.6,
  /** With this many signals or more the profile counts fully; below, linearly less (RECOMMENDER §5: about five). */
  fullConfidenceSignals: 5,
  exploration: {
    /** One slot in this many is exploration (RECOMMENDER §7: 1 in 8). */
    every: 8,
    /** "Well received": a Hot quality of at least this (1 + ln(1 + 6): two engaged repliers or two likes). */
    minQuality: 1 + Math.log1p(6),
    /** Explored posts the cursor remembers until the main order passes them. */
    maxRemembered: 30,
  },
  seen: {
    /** Each time a post was shown and not opened, its score is multiplied by this. */
    demotion: 0.7,
    /** Shown this many times without being opened: dropped (RECOMMENDER §7). */
    dropAfter: 3,
  },
} as const;

// ---------------------------------------------------------------------------------------------
// Inputs

/** A candidate: Hot's ranking inputs, what the caps count it against, and its tags. */
export type ForYouCandidate = HotInputs & CapKey & { id: number; tags: readonly string[] };

/** What the viewer's reading events say about one candidate, before the feed's `asOf`. */
export interface SeenStats {
  impressions: number;
  opened: boolean;
}

/** Who is asking: their account and the authors they mute. */
export interface ForYouViewer {
  account: string;
  muted: ReadonlySet<string>;
}

// ---------------------------------------------------------------------------------------------
// Scoring

/** The profile with each map's strongest value, so a match is affinity ÷ max (0–1). */
export interface Affinity {
  profile: InterestProfile;
  maxAuthor: number;
  maxCommunity: number;
  maxTag: number;
  /** 0–1: how much the profile bends Hot (signals ÷ FOR_YOU.fullConfidenceSignals, capped). */
  confidence: number;
}

const maxOf = (map: Record<string, number>) => Math.max(0, ...Object.values(map));

export function affinityOf(profile: InterestProfile): Affinity {
  return {
    profile,
    maxAuthor: maxOf(profile.authors),
    maxCommunity: maxOf(profile.communities),
    maxTag: maxOf(profile.tags),
    confidence: Math.min(1, Math.max(0, profile.signals) / FOR_YOU.fullConfidenceSignals),
  };
}

const ratio = (value: number | undefined, max: number) => (max > 0 && value !== undefined ? Math.min(1, Math.max(0, value / max)) : 0);

export type ForYouExclusion = "own" | "muted" | "opened" | "shown-too-often";

export interface ForYouBreakdown {
  hot: HotBreakdown;
  topicMatch: number;
  authorMatch: number;
  confidence: number;
  interest: number;
  /** Times shown and not opened before `asOf`. */
  impressions: number;
  seenFactor: number;
  score: number;
  /** Matches nothing in the profile and is well received: may fill an exploration slot. */
  explorable: boolean;
  /** Why the post is left out, or null. */
  excluded: ForYouExclusion | null;
}

/**
 * How a ranked feed built on For you's rules differs: Shorts (src/domain/feed/shorts.ts) passes its own
 * freshness half-life to Hot. Absent: For you itself, with Hot's.
 */
export interface RankingOptions {
  halfLifeHours?: number;
}

/** One candidate's For-you score with its parts. */
export function explainForYou(
  candidate: ForYouCandidate,
  affinity: Affinity,
  seen: SeenStats | undefined,
  viewer: ForYouViewer,
  asOf: Date,
  options: RankingOptions = {},
): ForYouBreakdown {
  const hot = explainHot(candidate, asOf, options.halfLifeHours);
  const { profile } = affinity;
  const authorMatch = ratio(profile.authors[candidate.author], affinity.maxAuthor);
  const communityMatch = candidate.community ? ratio(profile.communities[candidate.community], affinity.maxCommunity) : 0;
  const tagMatch = Math.max(0, ...candidate.tags.map((tag) => ratio(profile.tags[tag], affinity.maxTag)));
  const topicMatch = Math.max(communityMatch, tagMatch);
  const interest = 1 + affinity.confidence * (FOR_YOU.topicWeight * topicMatch + FOR_YOU.authorWeight * authorMatch);
  const impressions = seen && !seen.opened ? Math.max(0, seen.impressions) : 0;
  const seenFactor = FOR_YOU.seen.demotion ** impressions;
  const excluded: ForYouExclusion | null =
    candidate.author === viewer.account
      ? "own"
      : viewer.muted.has(candidate.author)
        ? "muted"
        : seen?.opened
          ? "opened"
          : impressions >= FOR_YOU.seen.dropAfter
            ? "shown-too-often"
            : null;
  return {
    hot,
    topicMatch,
    authorMatch,
    confidence: affinity.confidence,
    interest,
    impressions,
    seenFactor,
    score: interest * hot.score * seenFactor,
    explorable: topicMatch === 0 && authorMatch === 0 && hot.quality >= FOR_YOU.exploration.minQuality,
    excluded,
  };
}

/** The ranked candidates (exclusions removed), best first, newer id first on ties, and which may explore. */
export interface ForYouRanking {
  ranked: Ranked[];
  explorable: ReadonlySet<number>;
}

export function rankForYou(
  candidates: readonly ForYouCandidate[],
  affinity: Affinity,
  seen: ReadonlyMap<number, SeenStats>,
  viewer: ForYouViewer,
  asOf: Date,
  options: RankingOptions = {},
): ForYouRanking {
  const ranked: Ranked[] = [];
  const explorable = new Set<number>();
  for (const candidate of candidates) {
    const breakdown = explainForYou(candidate, affinity, seen.get(candidate.id), viewer, asOf, options);
    if (breakdown.excluded) continue;
    ranked.push({ id: candidate.id, score: breakdown.score });
    if (breakdown.explorable) explorable.add(candidate.id);
  }
  ranked.sort((a, b) => b.score - a.score || b.id - a.id);
  return { ranked, explorable };
}

// ---------------------------------------------------------------------------------------------
// Paging: the ranked order with exploration slots, then the public caps.

/**
 * Where a For-you scroll stands, carried in the cursor. Keysets, not offsets, so a profile rebuilt
 * between pages (a like, a save) moves a few posts without repeating or skipping the rest.
 * - `after`: the last post of the ranked order consumed;
 * - `explored`: posts shown in exploration slots that the ranked order has not reached yet (skipped
 *   when it does);
 * - `position`: slots consumed so far (decides which slot is exploration);
 * - `deferred`, `recent`: the caps' state (`CapCursor`).
 */
export interface ForYouCursorState {
  after: Ranked | null;
  explored: number[];
  position: number;
  deferred: number[];
  recent: number[];
}

export const START_FOR_YOU: ForYouCursorState = { after: null, explored: [], position: 0, deferred: [], recent: [] };

export interface ForYouPageItem {
  id: number;
  /** Shown in an exploration slot. */
  exploration: boolean;
  /** Held back or forced by a cap (`capPage`). */
  capDeferred: boolean;
  capForced: boolean;
}

export interface ForYouPagerPage {
  items: ForYouPageItem[];
  cursor: ForYouCursorState;
  hasMore: boolean;
}

const isExplorationSlot = (position: number) => (position + 1) % FOR_YOU.exploration.every === 0;

/**
 * The next `count` posts. First the remaining order is laid out: the ranked posts after
 * `cursor.after` (minus those already explored), with every FOR_YOU.exploration.every-th slot
 * taken by the best explorable post still waiting; then `capPage` (unchanged) applies the caps
 * to that sequence. What the caps consumed is mapped back onto the ranked keyset, so the whole
 * state is in the cursor and pages of any size give one sequence.
 */
export function forYouPage(
  ranking: ForYouRanking,
  keys: ReadonlyMap<number, CapKey>,
  cursor: ForYouCursorState,
  count: number,
): ForYouPagerPage {
  const { ranked, explorable } = ranking;
  const byId = new Map(ranked.map((item) => [item.id, item]));
  const explored = new Set(cursor.explored.filter((id) => byId.has(id)));
  const deferredIds = cursor.deferred.filter((id) => byId.has(id));
  const remaining = rankedAfter(ranked, cursor.after).filter((item) => !explored.has(item.id) && !deferredIds.includes(item.id));

  // Lay out the remaining order with exploration slots.
  const sequence: { item: Ranked; exploration: boolean }[] = [];
  const used = new Set<number>();
  let next = 0;
  let position = cursor.position;
  const explorePool = remaining.filter((item) => explorable.has(item.id));
  let exploreNext = 0;
  while (sequence.length < remaining.length) {
    while (next < remaining.length && used.has(remaining[next].id)) next += 1;
    while (exploreNext < explorePool.length && used.has(explorePool[exploreNext].id)) exploreNext += 1;
    const explore = isExplorationSlot(position) && exploreNext < explorePool.length;
    const item = explore ? explorePool[exploreNext] : remaining[next];
    if (!item) break;
    used.add(item.id);
    // A post that comes up in its own place is not an exploration pick.
    sequence.push({ item, exploration: explore && item.id !== remaining[next]?.id });
    position += 1;
  }

  // capPage over synthetic scores: the waiting (deferred) posts first, then the sequence.
  const total = deferredIds.length + sequence.length;
  const synthetic: Ranked[] = [...deferredIds.map((id) => ({ id })), ...sequence.map(({ item }) => item)].map(({ id }, index) => ({
    id,
    score: total - index,
  }));
  const lastDeferred = deferredIds.length > 0 ? synthetic[deferredIds.length - 1] : null;
  const capped = capPage(synthetic, keys, { after: lastDeferred, deferred: deferredIds, recent: cursor.recent }, count);

  // Map what was consumed back to the ranked keyset.
  const consumedUpTo = capped.cursor.after ? synthetic.findIndex(({ id }) => id === capped.cursor.after?.id) - deferredIds.length : -1;
  const consumed = sequence.slice(0, Math.max(0, consumedUpTo + 1));
  let after = cursor.after;
  const nextExplored = new Set(explored);
  for (const { item, exploration } of consumed) {
    if (exploration) nextExplored.add(item.id);
    else after = item;
  }
  const exploredIds = new Set(sequence.filter(({ exploration }) => exploration).map(({ item }) => item.id));
  const stillAhead = [...nextExplored].filter((id) => {
    const item = byId.get(id);
    return item !== undefined && (after === null || rankedAfter([item], after).length > 0);
  });

  return {
    items: capped.items.map(({ id, deferred, forced }) => ({ id, exploration: exploredIds.has(id), capDeferred: deferred, capForced: forced })),
    cursor: {
      after,
      explored: stillAhead.slice(-FOR_YOU.exploration.maxRemembered),
      position: cursor.position + consumed.length,
      deferred: capped.cursor.deferred,
      recent: capped.cursor.recent,
    },
    hasMore: capped.hasMore,
  };
}

// ---------------------------------------------------------------------------------------------
// The feed's result and cursor

/**
 * What the For-you tab shows:
 * - `not-logged-in`: an invitation to log in;
 * - `personal`: ranked by the profile;
 * - `cold`: no signals yet: Hot order (with the same rules), and a hint to like posts;
 * - `off`: the user turned personalisation off in Settings: Hot order, and a note saying so.
 */
export type ForYouMode = "personal" | "cold" | "off";

export type ForYouFeedResult = { status: "not-logged-in" } | { status: "ok"; mode: ForYouMode; page: PostFeedPage };

/** The mode for a profile: cold until it has a signal, off when the user said so. */
export const forYouMode = (personalise: boolean, profile: InterestProfile): ForYouMode =>
  !personalise ? "off" : profile.signals > 0 ? "personal" : "cold";

const rankedSchema = z.object({ score: z.number().nonnegative(), id: z.number().int() });
const idList = (max: number) => z.array(z.number().int()).max(max).default([]);

export const forYouCursorSchema = z.object({
  sort: z.literal("for-you"),
  /** Every page of one scroll ranks with the first page's clock and reading history. */
  asOf: z.iso.datetime(),
  after: rankedSchema.nullable(),
  explored: idList(FOR_YOU.exploration.maxRemembered),
  position: z.number().int().nonnegative(),
  deferred: idList(CAPS.maxDeferred),
  recent: idList(CAPS.window - 1),
});

export type ForYouCursor = z.infer<typeof forYouCursorSchema>;

export function encodeForYouCursor(asOf: Date, state: ForYouCursorState): string {
  const cursor: ForYouCursor = { sort: "for-you", asOf: asOf.toISOString(), ...state };
  return toBase64Url(JSON.stringify(cursor));
}

/** The cursor, or null for anything malformed (= the first page). */
export function decodeForYouCursor(value: string | null | undefined): ForYouCursor | null {
  if (!value || value.length > FEED_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = forYouCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const cursorState = ({ after, explored, position, deferred, recent }: ForYouCursor): ForYouCursorState => ({
  after,
  explored,
  position,
  deferred,
  recent,
});

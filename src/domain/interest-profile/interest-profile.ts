/**
 * The interest profile (docs/RECOMMENDER.md §2–§4): what an account is interested in, as affinities
 * per author, community and tag, built from behaviour that costs nothing and earns nothing: likes,
 * saves, comments, reblogs and reading, plus (at request time) follows and joined communities. Pure; runs
 * anywhere. The DAL is `interest-profile.data.ts`; the feed that reads it is
 * src/domain/feed/for-you.ts.
 *
 * EVERY weight and threshold of the profile is a named constant in this file. Never Hive votes,
 * payout, reputation or stake (CLAUDE.md §6).
 */

// ---------------------------------------------------------------------------------------------
// Tuning

export const PROFILE = {
  /** Points per signal (RECOMMENDER §2). Follows and joins feed the author / community terms only. */
  weights: {
    like: 3,
    save: 4,
    comment: 3,
    /**
     * Reblogging a post: public (it goes to every follower's feed under the user's name) and earns
     * nothing, so the strongest per-post signal, above a private save; as strong as a follow, but for
     * one post (its author, community and tags) instead of an author for good.
     */
    reblog: 5,
    follow: 5,
    join: 5,
    /** A post shown at least once and never opened, once per post however often it was shown (capped). */
    shownNotOpened: -0.2,
  },
  /** Every signal halves in weight every this many days (RECOMMENDER §4). */
  halfLifeDays: 30,
  /** Signals older than this are not read at all (their weight is under 2 % by then). */
  lookbackDays: 180,
  /** A post's signal goes to its author, its community, and is split across its first this many tags. */
  maxTagsPerPost: 5,
  /** Entries kept per map (authors, communities, tags), the strongest first: bounds the stored row. */
  maxEntries: 200,
} as const;

/** Reading time → points (RECOMMENDER §3). */
export const READING = {
  /** Under this much focused reading time it is a bounce: no signal. */
  bounceMs: 5_000,
  /** Reading time a client may report for one post in total (10 minutes); more is ignored. */
  maxDwellMs: 600_000,
  /** Expected reading time = words ÷ wordsPerMinute + secondsPerImage per image. */
  wordsPerMinute: 230,
  secondsPerImage: 4,
  /** Completion (dwell ÷ expected, capped at 1) at or above `completion` gives `points`, best first. */
  steps: [
    { completion: 0.9, points: 3 },
    { completion: 0.6, points: 2 },
    { completion: 0.3, points: 1 },
  ],
} as const;

// ---------------------------------------------------------------------------------------------
// Types

/** A name → affinity map (positive values only once stored). */
export type AffinityMap = Record<string, number>;

/** An account's stored profile: what `interest_profile` holds, as the feed reads it. */
export interface InterestProfile {
  authors: AffinityMap;
  communities: AffinityMap;
  tags: AffinityMap;
  /** Positive signals it was built from. */
  signals: number;
}

export const EMPTY_PROFILE: InterestProfile = { authors: {}, communities: {}, tags: {}, signals: 0 };

/** What a signal is about: the post's author, community and tags (null / empty when the post is not in our mirror). */
export interface SignalTarget {
  author: string;
  community: string | null;
  tags: readonly string[];
}

/**
 * One piece of evidence about the account, as the DAL reads it:
 * - `like`, `save`, `comment`, `reblog`: one each per post;
 * - `reading`: everything the account's reading events say about one post (impressions, opened,
 *   total dwell), with the post's length when we know it.
 */
export type ProfileEvidence =
  | (SignalTarget & { kind: "like" | "save" | "comment" | "reblog"; at: Date })
  | (SignalTarget & {
      kind: "reading";
      at: Date;
      impressions: number;
      opened: boolean;
      dwellMs: number;
      /** Words and images of the post; null when it is not in our mirror (no completion then). */
      wordCount: number | null;
      imageCount: number | null;
    });

// ---------------------------------------------------------------------------------------------
// Reading

/** Expected reading time of a post, milliseconds. */
export function expectedReadingMs(wordCount: number, imageCount: number): number {
  return (Math.max(0, wordCount) / READING.wordsPerMinute) * 60_000 + Math.max(0, imageCount) * READING.secondsPerImage * 1_000;
}

/** Completion 0–1: dwell ÷ expected reading time, capped at 1; null when the length is unknown or zero. */
export function readingCompletion(dwellMs: number, wordCount: number | null, imageCount: number | null): number | null {
  if (wordCount === null) return null;
  const expected = expectedReadingMs(wordCount, imageCount ?? 0);
  if (expected <= 0) return null;
  return Math.min(1, Math.min(dwellMs, READING.maxDwellMs) / expected);
}

/** Points for reading one post (0–3): nothing under the bounce time or without a known length. */
export function readingPoints(dwellMs: number, wordCount: number | null, imageCount: number | null): number {
  if (dwellMs < READING.bounceMs) return 0;
  const completion = readingCompletion(dwellMs, wordCount, imageCount);
  if (completion === null) return 0;
  return READING.steps.find((step) => completion >= step.completion)?.points ?? 0;
}

/** The points one piece of evidence is worth before decay (negative for shown-not-opened). */
export function evidencePoints(evidence: ProfileEvidence): number {
  if (evidence.kind !== "reading") return PROFILE.weights[evidence.kind];
  if (!evidence.opened) return evidence.impressions > 0 ? PROFILE.weights.shownNotOpened : 0;
  return readingPoints(evidence.dwellMs, evidence.wordCount, evidence.imageCount);
}

/** 0.5 ^ (age ÷ half-life); 1 for anything in the future. */
export function decay(at: Date, now: Date): number {
  const days = Math.max(0, (now.getTime() - at.getTime()) / 86_400_000);
  return 0.5 ** (days / PROFILE.halfLifeDays);
}

// ---------------------------------------------------------------------------------------------
// Building

const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value);

/** The strongest `PROFILE.maxEntries` positive entries, rounded to 4 decimals, as a plain object. */
function topPositive(map: Map<string, number>): AffinityMap {
  return Object.fromEntries(
    [...map.entries()]
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, PROFILE.maxEntries)
      .map(([key, value]) => [key, Math.round(value * 10_000) / 10_000]),
  );
}

/**
 * The profile from the evidence, decayed to `now`. Each signal's points go to the post's author,
 * its community, and are split evenly across its first PROFILE.maxTagsPerPost tags. Evidence about
 * the account's own posts is ignored (liking yourself says nothing new). Deterministic.
 */
export function buildInterestProfile(account: string, evidence: readonly ProfileEvidence[], now: Date): InterestProfile {
  const authors = new Map<string, number>();
  const communities = new Map<string, number>();
  const tags = new Map<string, number>();
  let signals = 0;
  for (const item of evidence) {
    if (item.author === account) continue;
    const points = evidencePoints(item);
    if (points === 0) continue;
    if (points > 0) signals += 1;
    const value = points * decay(item.at, now);
    add(authors, item.author, value);
    if (item.community) add(communities, item.community, value);
    const postTags = item.tags.slice(0, PROFILE.maxTagsPerPost);
    for (const tag of postTags) add(tags, tag, value / postTags.length);
  }
  return { authors: topPositive(authors), communities: topPositive(communities), tags: topPositive(tags), signals };
}

/** Accounts and communities the viewer chose on chain: added at request time, never decayed. */
export interface ProfileRelations {
  following: readonly string[];
  joined: readonly string[];
}

/** The profile plus follows (author +5 each) and joined communities (community +5 each), each counted as a signal. */
export function withRelations(profile: InterestProfile, relations: ProfileRelations): InterestProfile {
  const authors = { ...profile.authors };
  const communities = { ...profile.communities };
  for (const name of relations.following) authors[name] = (authors[name] ?? 0) + PROFILE.weights.follow;
  for (const name of relations.joined) communities[name] = (communities[name] ?? 0) + PROFILE.weights.join;
  return {
    authors,
    communities,
    tags: profile.tags,
    signals: profile.signals + relations.following.length + relations.joined.length,
  };
}

/** A stored map read back: only finite positive numbers survive (the column is JSON). */
export function parseAffinityMap(value: unknown): AffinityMap {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0),
  );
}

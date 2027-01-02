/**
 * The interest profile (docs/RECOMMENDER.md §2–§4): what an account is interested in, as affinities
 * per author, community, tag and term (distinctive words, src/domain/interest-profile/terms.ts),
 * plus the fading end of the per-author response measure (RESPONSE below), built from behaviour that costs nothing and earns nothing: likes,
 * saves, comments, reblogs and reading, plus (at request time) follows and joined communities. Pure; runs
 * anywhere. The DAL is `interest-profile.data.ts`; the feed that reads it is
 * src/domain/feed/for-you.ts.
 *
 * EVERY weight and threshold of the profile is a named constant in this file. Never Hive votes,
 * payout, reputation or stake (CLAUDE.md §6).
 */

import { termAffinities, termShares, TERMS } from "./terms";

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
    /**
     * "Not interested" on a post (its menu, src/domain/not-interested): the one negative signal, as
     * RECOMMENDER §2 planned it. As strong as a reblog the other way: an explicit "not this", worth
     * more than any inferred one (ignored impressions only fade gradually, RESPONSE). It goes to the
     * post's author, community, tags and words like every signal and decays the same way; it never
     * counts as a signal (the profile's confidence does not move) and never as a response.
     */
    notInterested: -5,
    follow: 5,
    join: 5,
  },
  /** Every signal halves in weight every this many days (RECOMMENDER §4). */
  halfLifeDays: 30,
  /** Signals older than this are not read at all (their weight is under 2 % by then). */
  lookbackDays: 180,
  /** A post's signal goes to its author, its community, and is split across its first this many tags. */
  maxTagsPerPost: 5,
  /** Entries kept per map (authors, communities, tags), the strongest first: bounds the stored row. */
  maxEntries: 200,
  /**
   * Seeding from the account's own history (docs/RECOMMENDER.md §5, "Seeded from your own history"):
   * where the reader posts and comments says what they care about, before they like anything here.
   * Weak topic signals only: the community and tags of their own root posts (`ownPost`) and of the
   * posts they comment on (`ownComment`), never an author affinity (not for themself, not for the
   * post they answered: a comment made here is already the +3 `comment` signal). Decayed like
   * everything else.
   * - weights: below a like (3) and a read (1–3): posting in a community is about the writer, a
   *   signal of topic, not of taste in others' posts; a comment a half of a post.
   * - maxPerKey: a daily poster in one community would otherwise pile up ~20 points there and drown
   *   every like; seeding adds at most two likes' worth (6) per community or tag.
   * - maxSignals: the seed counts as at most this many signals toward confidence, so a prolific
   *   poster does not get a "fully known" profile from their own output (FOR_YOU.fullConfidenceSignals 15).
   * - maxRows: at most this many of the newest own posts and comments are read per rebuild.
   */
  seed: {
    weights: { ownPost: 1, ownComment: 0.5 },
    maxPerKey: 6,
    maxSignals: 5,
    maxRows: 200,
  },
} as const;

/**
 * The response measure (docs/RECOMMENDER.md "Response and fatigue"): ONE per-reader balance per
 * author, community, tag and term between being shown and being responded to. Responses (opening a
 * post, browsing its card's pictures, a like, save, comment or reblog; never a Hive vote) build the positive affinities above and
 * each cancels `responseCredit` ignored impressions; impressions of posts never opened beyond that,
 * past a `grace` allowance, fade the key: factor = floor + (1 − floor) × e^(−excess ÷ scale).
 * Everything decays with PROFILE.halfLifeDays, so a faded author comes back by itself, and any new
 * response lifts them at once.
 */
export const RESPONSE = {
  /** Ignored impressions (net of credit) allowed before anything fades. */
  grace: 5,
  /** One response cancels this many ignored impressions. */
  responseCredit: 5,
  /** Impressions counted per post at most (For you drops a post after 3 unopened ones). */
  impressionsPerPost: 3,
  /** Authors: e.g. 13 ignored impressions with no response → ×0.40, 21 → ×0.18, 29 → ×0.09; floor ×0.05. */
  author: { scale: 8, floor: 0.05 },
  /** A followed author never fades below this: the follow is an explicit choice. */
  followedFloor: 0.6,
  /** Communities, tags and terms fade more gently (a wrong guess is forgotten, a broad topic is not buried). */
  topic: { scale: 25, floor: 0.4 },
  /** Faded authors kept in the stored row, the most faded first. */
  maxFaded: 200,
} as const;

/** How far a key has faded: 1 at no excess, sliding to the curve's floor. */
export function fadeFactor(excess: number, curve: { scale: number; floor: number }): number {
  return curve.floor + (1 - curve.floor) * Math.exp(-Math.max(0, excess) / curve.scale);
}

/** Ignored impressions beyond the allowance and the responses' credit (0 when responses keep up). */
export const fadeExcess = (ignored: number, responded: number): number =>
  Math.max(0, ignored - RESPONSE.responseCredit * responded - RESPONSE.grace);

/** Reading time → points (RECOMMENDER §3). */
export const READING = {
  /** Under this much focused reading time it is a bounce: no signal. */
  bounceMs: 5_000,
  /** Reading time a client may report for one post in total (10 minutes); more is ignored. */
  maxDwellMs: 600_000,
  /** Expected reading time = words ÷ wordsPerMinute + secondsPerImage per image. */
  wordsPerMinute: 230,
  secondsPerImage: 4,
  /**
   * The least time completion is measured against (`completionBaseMs`). Without it a 20-word post
   * (5 s expected) or a snap counted as fully read after 5 s, the bounce time itself, so a glance
   * earned 3 points and the best read quality. 15 s is three bounce times: a real look at a short
   * post, a few photos (about four pictures at 4 s) or a snap, and about 58 words at 230 wpm, so
   * only posts shorter than that are affected; at 5 s a short post now earns 1 point (completion
   * 0.33), at 9 s 2, at 13.5 s 3. Longer (20 s+) would make a reader who reads a short poem twice
   * look like a skimmer. Only for completion: `expectedReadingMs` (the composer's "n min read") is
   * the plain estimate.
   */
  minExpectedMs: 15_000,
  /** Completion (dwell ÷ expected, capped at 1) at or above `completion` gives `points`, best first. */
  steps: [
    { completion: 0.9, points: 3 },
    { completion: 0.6, points: 2 },
    { completion: 0.3, points: 1 },
  ],
  /**
   * Browsing a feed card's pictures (the `gallery` reading event) up to at least `minPicture`: worth
   * `points`, as much as a short read (a modest signal: a look, not a read). A post both browsed and
   * read counts the better of the two, never both.
   */
  gallery: { minPicture: 2, points: 1 },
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
  /** Distinctive words of the posts responded to (terms.ts). */
  terms: AffinityMap;
  /** Author → ignored impressions beyond the credit (`fadeExcess`); the feed turns it into a factor. */
  fatigue: AffinityMap;
  /**
   * Authors followed by several accounts the reader follows (network.ts: 0–1, the strongest 1).
   * Written by the `network` stream, never by a rebuild; absent until its first refresh.
   */
  network?: AffinityMap;
  /** Positive signals it was built from. */
  signals: number;
  /**
   * Distinct authors with a positive affinity plus joined communities, for the feed's confidence
   * (FOR_YOU.fullConfidenceBreadth). Set by `withRelations`; absent on a stored row (the feed then
   * counts its authors).
   */
  breadth?: number;
}

export const EMPTY_PROFILE: InterestProfile = { authors: {}, communities: {}, tags: {}, terms: {}, fatigue: {}, signals: 0 };

/** What a signal is about: the post's author, community, tags and stored words (null / empty when the post is not in our mirror). */
export interface SignalTarget {
  author: string;
  community: string | null;
  tags: readonly string[];
  /** The post's distinctive words (`content_term`); absent or empty when not computed. */
  terms?: readonly string[];
}

/**
 * One piece of evidence about the account, as the DAL reads it:
 * - `like`, `save`, `comment`, `reblog`: one each per post;
 * - `notInterested`: the reader marked the post "Not interested" (a negative signal);
 * - `ownPost`, `ownComment`: a root post the account wrote, or the post it commented on (seeding,
 *   PROFILE.seed): only the community and tags are used;
 * - `reading`: everything the account's reading events say about one post (impressions, opened,
 *   total dwell, how far its card's pictures were browsed), with the post's length when we know it.
 */
export type ProfileEvidence =
  | (SignalTarget & { kind: "like" | "save" | "comment" | "reblog" | "notInterested"; at: Date })
  | (SignalTarget & { kind: SeedKind; at: Date })
  | (SignalTarget & {
      kind: "reading";
      at: Date;
      impressions: number;
      opened: boolean;
      dwellMs: number;
      /** The furthest picture reached in the post's card gallery (1-based); 0 when not browsed. Absent = 0. */
      galleryPicture?: number;
      /** Words and images of the post; null when it is not in our mirror (no completion then). */
      wordCount: number | null;
      imageCount: number | null;
    });

/** The seeding kinds (PROFILE.seed): topic only. */
export type SeedKind = keyof typeof PROFILE.seed.weights;
const isSeed = (evidence: ProfileEvidence): evidence is SignalTarget & { kind: SeedKind; at: Date } => evidence.kind in PROFILE.seed.weights;

// ---------------------------------------------------------------------------------------------
// Reading

/** Expected reading time of a post, milliseconds. */
export function expectedReadingMs(wordCount: number, imageCount: number): number {
  return (Math.max(0, wordCount) / READING.wordsPerMinute) * 60_000 + Math.max(0, imageCount) * READING.secondsPerImage * 1_000;
}

/**
 * The time a read is measured against: the expected reading time, never under READING.minExpectedMs;
 * null when the length is unknown or zero (no completion then). The SQL twin is
 * `READING_SQL.completion` (src/domain/reading/reading-columns.data.ts), built from the same constants.
 */
export function completionBaseMs(wordCount: number | null, imageCount: number | null): number | null {
  if (wordCount === null) return null;
  const expected = expectedReadingMs(wordCount, imageCount ?? 0);
  return expected > 0 ? Math.max(READING.minExpectedMs, expected) : null;
}

/** Completion 0–1: dwell ÷ `completionBaseMs`, capped at 1; null when the length is unknown or zero. */
export function readingCompletion(dwellMs: number, wordCount: number | null, imageCount: number | null): number | null {
  const base = completionBaseMs(wordCount, imageCount);
  if (base === null) return null;
  return Math.min(1, Math.min(dwellMs, READING.maxDwellMs) / base);
}

/** Points for reading one post (0–3): nothing under the bounce time or without a known length. */
export function readingPoints(dwellMs: number, wordCount: number | null, imageCount: number | null): number {
  if (dwellMs < READING.bounceMs) return 0;
  const completion = readingCompletion(dwellMs, wordCount, imageCount);
  if (completion === null) return 0;
  return READING.steps.find((step) => completion >= step.completion)?.points ?? 0;
}

/** Points for browsing a card's pictures up to `picture` (READING.gallery). */
export const galleryPoints = (picture: number | undefined): number => ((picture ?? 0) >= READING.gallery.minPicture ? READING.gallery.points : 0);

/**
 * The points one piece of evidence is worth before decay: a signal's weight (negative for "Not
 * interested"); for reading, the better of the read (when opened) and the card's pictures browsed (0
 * for a post shown and left alone: that is the response measure's).
 */
export function evidencePoints(evidence: ProfileEvidence): number {
  if (isSeed(evidence)) return PROFILE.seed.weights[evidence.kind];
  if (evidence.kind !== "reading") return PROFILE.weights[evidence.kind];
  const read = evidence.opened ? readingPoints(evidence.dwellMs, evidence.wordCount, evidence.imageCount) : 0;
  return Math.max(read, galleryPoints(evidence.galleryPicture));
}

/**
 * Whether the evidence is a response (opened, pictures browsed, liked, saved, commented, reblogged),
 * and how many impressions it ignored. "Not interested" is neither: it is its own negative points.
 */
export function responseOf(evidence: ProfileEvidence): { responded: boolean; ignored: number } {
  if (evidence.kind === "notInterested" || isSeed(evidence)) return { responded: false, ignored: 0 };
  if (evidence.kind !== "reading") return { responded: true, ignored: 0 };
  if (evidence.opened || galleryPoints(evidence.galleryPicture) > 0) return { responded: true, ignored: 0 };
  return { responded: false, ignored: Math.min(Math.max(0, evidence.impressions), RESPONSE.impressionsPerPost) };
}

/** 0.5 ^ (age ÷ half-life); 1 for anything in the future. */
export function decay(at: Date, now: Date): number {
  const days = Math.max(0, (now.getTime() - at.getTime()) / 86_400_000);
  return 0.5 ** (days / PROFILE.halfLifeDays);
}

// ---------------------------------------------------------------------------------------------
// Building

const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value);

/** The strongest `limit` positive entries, rounded to 4 decimals, as a plain object. */
function topPositive(map: Map<string, number>, limit: number = PROFILE.maxEntries): AffinityMap {
  return Object.fromEntries(
    [...map.entries()]
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([key, value]) => [key, Math.round(value * 10_000) / 10_000]),
  );
}

/** Shown-versus-responded tallies per key of one kind (decayed). */
class Tally {
  private readonly ignored = new Map<string, number>();
  private readonly responded = new Map<string, number>();
  note(key: string, ignored: number, responded: number) {
    if (ignored > 0) add(this.ignored, key, ignored);
    if (responded > 0) add(this.responded, key, responded);
  }
  excess(key: string): number {
    return fadeExcess(this.ignored.get(key) ?? 0, this.responded.get(key) ?? 0);
  }
  excesses(): Map<string, number> {
    return new Map([...this.ignored.keys()].map((key) => [key, this.excess(key)]));
  }
}

/** Topic affinities faded by their response measure (RESPONSE.topic). */
const faded = (map: Map<string, number>, tally: Tally) =>
  new Map([...map.entries()].map(([key, value]) => [key, value * fadeFactor(tally.excess(key), RESPONSE.topic)]));

/**
 * The profile from the evidence, decayed to `now`. Each signal's points go to the post's author,
 * its community, are split evenly across its first PROFILE.maxTagsPerPost tags, and across its
 * stored words (`termAffinities`). The response measure (RESPONSE) counts, per author, community,
 * tag and word, the impressions ignored against the responses: topics fade here, authors' excess is
 * stored for the feed (which knows who is followed). Negative points ("Not interested") are
 * subtracted from the same keys (words too, without the two-authors rule) and never counted in
 * `signals`; a key left at zero or below is not stored. Seeding evidence (own posts and comments,
 * PROFILE.seed) adds only to communities and tags, at most PROFILE.seed.maxPerKey per key, and counts
 * as at most PROFILE.seed.maxSignals signals. Other evidence about the account's own posts is ignored
 * (liking yourself says nothing new). Deterministic.
 */
export function buildInterestProfile(account: string, evidence: readonly ProfileEvidence[], now: Date): InterestProfile {
  const authors = new Map<string, number>();
  const communities = new Map<string, number>();
  const tags = new Map<string, number>();
  const termPosts: { author: string; value: number; terms: readonly string[] }[] = [];
  const termPenalties = new Map<string, number>();
  const tallies = { authors: new Tally(), communities: new Tally(), tags: new Tally(), terms: new Tally() };
  let signals = 0;
  const seeded = { communities: new Map<string, number>(), tags: new Map<string, number>(), count: 0 };
  for (const item of evidence) {
    if (isSeed(item)) {
      const value = evidencePoints(item) * decay(item.at, now);
      const postTags = item.tags.slice(0, PROFILE.maxTagsPerPost);
      if (item.community) add(seeded.communities, item.community, value);
      for (const tag of postTags) add(seeded.tags, tag, value / postTags.length);
      if (item.community || postTags.length > 0) seeded.count += 1;
      continue;
    }
    if (item.author === account) continue;
    const weight = decay(item.at, now);
    const { responded, ignored } = responseOf(item);
    const postTags = item.tags.slice(0, PROFILE.maxTagsPerPost);
    const postTerms = item.terms ?? [];
    const shown = ignored * weight;
    const answered = responded ? weight : 0;
    tallies.authors.note(item.author, shown, answered);
    if (item.community) tallies.communities.note(item.community, shown, answered);
    for (const tag of postTags) tallies.tags.note(tag, shown, answered);
    for (const word of postTerms) tallies.terms.note(word, shown, answered);
    const points = evidencePoints(item);
    if (points === 0) continue;
    if (points > 0) signals += 1;
    const value = points * weight;
    add(authors, item.author, value);
    if (item.community) add(communities, item.community, value);
    for (const tag of postTags) add(tags, tag, value / postTags.length);
    if (points > 0 && postTerms.length > 0) termPosts.push({ author: item.author, value, terms: postTerms });
    if (points < 0) for (const [word, share] of termShares(postTerms)) add(termPenalties, word, value * share);
  }
  for (const [key, value] of seeded.communities) add(communities, key, Math.min(value, PROFILE.seed.maxPerKey));
  for (const [key, value] of seeded.tags) add(tags, key, Math.min(value, PROFILE.seed.maxPerKey));
  signals += Math.min(seeded.count, PROFILE.seed.maxSignals);
  const terms = termAffinities(termPosts);
  for (const [word, penalty] of termPenalties) if (terms.has(word)) add(terms, word, penalty);
  return {
    authors: topPositive(authors),
    communities: topPositive(faded(communities, tallies.communities)),
    tags: topPositive(faded(tags, tallies.tags)),
    terms: topPositive(faded(terms, tallies.terms), TERMS.maxTerms),
    fatigue: topPositive(tallies.authors.excesses(), RESPONSE.maxFaded),
    signals,
  };
}

/**
 * How much one author's posts count for this reader, from the response measure's author end: 1
 * until the ignored impressions pass the allowance, then sliding to RESPONSE.author.floor (or
 * RESPONSE.followedFloor for an author the reader follows).
 */
export function authorFade(profile: InterestProfile, author: string, followed: boolean): number {
  const factor = fadeFactor(profile.fatigue[author] ?? 0, RESPONSE.author);
  return followed ? Math.max(RESPONSE.followedFloor, factor) : factor;
}

/** Accounts and communities the viewer chose on chain: added at request time, never decayed. */
export interface ProfileRelations {
  following: readonly string[];
  joined: readonly string[];
}

/**
 * The profile plus follows (author +5 each) and joined communities (community +5 each), each counted
 * as a signal; its breadth is then the distinct authors (liked, read … or followed) plus the joined
 * communities.
 */
export function withRelations(profile: InterestProfile, relations: ProfileRelations): InterestProfile {
  const authors = { ...profile.authors };
  const communities = { ...profile.communities };
  for (const name of relations.following) authors[name] = (authors[name] ?? 0) + PROFILE.weights.follow;
  for (const name of relations.joined) communities[name] = (communities[name] ?? 0) + PROFILE.weights.join;
  return {
    ...profile,
    authors,
    communities,
    signals: profile.signals + relations.following.length + relations.joined.length,
    breadth: Object.keys(authors).length + new Set(relations.joined).size,
  };
}

/** A stored map read back: only finite positive numbers survive (the column is JSON). */
export function parseAffinityMap(value: unknown): AffinityMap {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0),
  );
}

import { z } from "zod";

import { authorFade, type InterestProfile } from "@/domain/interest-profile/interest-profile";
import type { PostFeedPage } from "@/domain/post/post";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

import {
  CAPS,
  capPage,
  CONTENT_FLOOR,
  explainHot,
  isEmptyShell,
  rankedAfter,
  type CapKey,
  type HotBreakdown,
  type HotInputs,
  type Ranked,
} from "./feed";
import { readPriors, readQuality, type ReadPriors } from "./read-quality";

/**
 * "For you" (docs/RECOMMENDER.md §6–§7, §12, "Discovery"): the logged-in user's posts feed, ranked by
 * what they are interested in, built to DISCOVER good posts that got no attention yet. Pure and
 * deterministic for given inputs; the DAL is `for-you.data.ts`.
 *
 *   score      = interest × popularity × penalty × freshness × read × discovery × author fade × seen
 *   interest   = 1 + confidence × (topic·topic_match + term·term_match + author·author_match + follow·followed)
 *   popularity = Hot's quality ^ α, α = 1 − confidence × (1 − FOR_YOU.popularity.minExponent)
 *   penalty, freshness: Hot's (src/domain/feed/feed.ts): interest-free, never payout or votes
 *   read       = read quality (read-quality.ts) ^ confidence: what readers shown it did (anonymous counts)
 *   discovery  = 1 + confidence × boost × (1 − readers ÷ budget) for a quiet, on-profile post that
 *                clears the quality floor and has been shown to few readers so far; 1 otherwise
 *   author fade = the reader's response measure for the author (interest-profile.ts RESPONSE)
 *   seen       = FOR_YOU.seen.demotion ^ (times shown without being opened)
 *
 * Matches are 0–1: the post's affinity divided by the profile's strongest one (topic = the best of
 * its community and its tags; term = its stored words' affinities summed, capped). Confidence grows
 * with the number of signals, so a thin profile bends Hot only a little, and an empty one (cold, off)
 * IS Hot: α = 1 and every other factor 1. With a full profile popularity counts with α = 0.5, so a
 * strongly matching post nobody reacted to yet (quality 1) can beat a weakly matching popular one
 * (quality 4.4 → 2.1).
 *
 * The pager gives slots to three kinds of pick, each the best waiting post of its pool (or the
 * natural next post when that already is one): every 4th slot from position 2 a followed author's
 * post (1 in 4); every 8th from position 4 a discovery post (on-profile, undiscovered); every 8th an
 * exploration post (well received, matching nothing). The public caps apply after (`capPage`).
 * Left out: the viewer's own posts, muted authors, posts they marked "Not interested", posts they opened or liked, posts shown
 * FOR_YOU.seen.dropAfter times without being opened, and authors under the reputation floor
 * (CONTENT_FLOOR.minReputation: a spam exclusion, never a ranking term) unless followed.
 *
 * Fresh on reload (`splitFresh`, `forYouFeedPage`): a post shown and not opened within
 * FOR_YOU.seen.holdBackHours before the list's clock is held back; the list is the fresh posts
 * first, then, under "You're caught up", the held-back ones in their score order, so it never ends
 * empty. Every page of one list uses the first page's clock and what the browser said it had just
 * shown (both in the cursor), so what is shown while scrolling never reshuffles the list.
 *
 * EVERY weight and threshold of the feed is a named constant here or in feed.ts / interest-profile.ts.
 */

// ---------------------------------------------------------------------------------------------
// Tuning

export const FOR_YOU = {
  /**
   * Topic affinity weighs 1.0, terms (finer topics) as much. Author affinity was 0.6 (RECOMMENDER §6);
   * raised to 1.0 (2026-12-25) so an author the reader keeps opening, reading and liking reaches the
   * first screen with a quiet post: at 0.6 a favourite's unreacted post (interest 1.6, popularity 1)
   * lost to a post matching nothing with a few reactions (two likes and two repliers: quality 3.5,
   * popularity 1.87); at 1.0 it wins (2.0). The per-author cap still bounds a favourite to 2 posts in
   * any 20.
   */
  topicWeight: 1,
  termWeight: 1,
  authorWeight: 1,
  /** A followed author's post: on top of the follow's author affinity (PROFILE.weights.follow). */
  followWeight: 0.5,
  /**
   * An author the reader does not follow but several of their follows do (the profile's `network`,
   * network.ts), scaled by the strength (0–1). Below a follow (author affinity 1 from the follow's
   * points plus followWeight 0.5), around a liked author's affinity: the strongest network author's
   * quiet post (interest 1.6) ties a post matching nothing with a few reactions (popularity ~1.6 at
   * α 0.5). It also counts as a match for discovery, so such a post can take a first-chance slot.
   */
  networkWeight: 0.6,
  /**
   * How much the profile bends Hot (`confidenceOf`): confidence = min(1, signals ÷ fullConfidenceSignals,
   * breadth ÷ fullConfidenceBreadth). Both must be met for a fully personal feed; below either,
   * linearly less, so a thin profile still personalises a little.
   *
   * Signals: about 15 (it was 5, RECOMMENDER §5's "about five"; 2027-01-02): five likes are one
   * afternoon, too little to stop showing the reader what everyone reads. 15 is a few sessions of
   * likes, saves, reads and follows.
   *
   * Breadth: the distinct authors the profile holds (responded to or followed) plus the communities
   * the reader joined, at least 4. Without it, fifteen likes on one friend's posts would make every
   * quiet post by that friend outrank the whole site: one author (or one author and their
   * community) is a favourite, not a taste. Four keeps a new reader who follows a couple of people
   * and joins a couple of communities from waiting long. Examples: 5 likes on one author →
   * min(0.33, 0.25) = 0.25; 15 likes on one author → 0.25; 15 signals over 4 authors → 1; 3 joins
   * and nothing else → min(0.2, 0.75) = 0.2.
   */
  fullConfidenceSignals: 15,
  fullConfidenceBreadth: 4,
  terms: {
    /** The sum of a post's matched word ratios that counts as a full term match (one strong word and a weak one). */
    fullMatch: 1.5,
  },
  popularity: {
    /** Hot's quality counts with this exponent for a full profile (1 = Hot's weight, 0 = ignored). */
    minExponent: 0.5,
  },
  exploration: {
    /** One slot in this many is exploration (RECOMMENDER §7: 1 in 8). */
    every: 8,
    /** "Well received": a Hot quality of at least this (1 + ln(1 + 6): two engaged repliers or two likes). */
    minQuality: 1 + Math.log1p(6),
  },
  discovery: {
    /** One slot in this many is discovery, at `at` within each run (4: halfway between exploration slots). */
    every: 8,
    at: 4,
    /** The post matches the profile at least this much (topic or term). */
    minMatch: 0.3,
    /**
     * The first-impressions boost when nobody was shown it yet; it shrinks as readers are shown it.
     * Modest on purpose: the discovery slots do most of the work. At 0.6 discovery posts took 31 of
     * the fixture's top 40 (2026-12-25); at 0.25 the ranked order stays led by interest.
     */
    boost: 0.25,
    /** Distinct readers shown it before the boost is gone (then read quality decides). */
    readerBudget: 30,
    /** For an author whose account is under `newAuthorDays` days old (or unknown): a smaller budget. */
    newAuthorBudget: 10,
    newAuthorDays: 30,
    /** Substance: at least this many words, or this many images (and never an empty shell). */
    minWords: 50,
    minImages: 2,
  },
  followed: {
    /** One slot in this many goes to a followed author's post, at `at` within each run. */
    every: 4,
    at: 2,
    /** Only fresh posts take followed slots (older ones still rank on their score); Following has them all. */
    maxAgeHours: 72,
  },
  /** Posts picked into slots that the cursor remembers until the main order passes them. */
  maxPulled: 40,
  seen: {
    /**
     * Each time a post was shown and not opened, its score is multiplied by this. It is also the
     * "returns with a reduced score" of a post coming back after its hold (`holdBackHours`): once
     * shown ×0.7, twice ×0.49.
     */
    demotion: 0.7,
    /** Shown this many times without being opened: dropped (RECOMMENDER §7). */
    dropAfter: 3,
    /**
     * Fresh on reload (owner, 2027-01-01: "when I reload, bring a new set of posts"): a post shown
     * and not opened less than this many hours before the list's clock is held back from the fresh
     * part of the list; it waits under "You're caught up" (`splitFresh`). About a day: a reload,
     * the next visit in the evening and the next morning's first look each start with posts not
     * shown yet, and a post the reader scrolled past yesterday can come back today (demoted) rather
     * than be lost. Shorter (a few hours) would bring back this morning's posts at lunch; longer
     * would hold most of a 7-day window's quiet posts back for a reader who scrolls a lot.
     */
    holdBackHours: 24,
    /**
     * Posts the browser showed just before this list was asked for, which may not be stored yet (the
     * last impressions are sent in a batch, a reload can arrive first): at most this many are read
     * from the browser's note (`JUST_SHOWN`, reading.ts) and carried in the cursor.
     */
    maxJustShown: 30,
  },
} as const;

// ---------------------------------------------------------------------------------------------
// Inputs

/**
 * What the discovery path knows about a candidate beyond Hot's inputs (`DISCOVERY_COLUMNS`,
 * hot-inputs.data.ts). Absent for feeds that do not read them (Shorts): then no discovery, read
 * quality 1, no term match, no reputation floor.
 */
export interface DiscoveryFacts {
  wordCount: number | null;
  imageCount: number | null;
  /** The author's display reputation; null when not read yet. */
  authorReputation: number | null;
  authorCreatedAt: Date | null;
  /** The post's stored distinctive words (`content_term`). */
  terms: readonly string[];
  /** Anonymous counts (`post_read_stats`). */
  readers: number;
  opens: number;
  completionSum: number;
}

/** A candidate: Hot's ranking inputs, what the caps count it against, its tags and (when read) its discovery facts. */
export type ForYouCandidate = HotInputs & CapKey & { id: number; tags: readonly string[] } & Partial<DiscoveryFacts>;

/** What the viewer's reading events (and likes) say about one candidate, before the feed's `asOf`. */
export interface SeenStats {
  impressions: number;
  /** Opened, read, or its pictures browsed: engaged with (never shown again in For you). */
  opened: boolean;
  /** The last impression, when known (For you's hold: `isHeldBack`). */
  lastShownAt?: Date | null;
  /** Liked by the viewer (our like index): dealt with, never shown again in For you. */
  liked?: boolean;
  /** Marked "Not interested" by the viewer (src/domain/not-interested): never shown in For you. */
  notInterested?: boolean;
}

/** Who is asking: their account, the authors they mute and the authors they follow. */
export interface ForYouViewer {
  account: string;
  muted: ReadonlySet<string>;
  followed?: ReadonlySet<string>;
}

// ---------------------------------------------------------------------------------------------
// Scoring

/** The profile with each map's strongest value, so a match is affinity ÷ max (0–1). */
export interface Affinity {
  profile: InterestProfile;
  maxAuthor: number;
  maxCommunity: number;
  maxTag: number;
  maxTerm: number;
  maxNetwork: number;
  /** 0–1: how much the profile bends Hot (`confidenceOf`). */
  confidence: number;
}

const maxOf = (map: Record<string, number>) => Math.max(0, ...Object.values(map));

/**
 * The profile's breadth: distinct authors with a positive affinity plus joined communities
 * (`withRelations` sets it; a stored profile without relations counts its authors).
 */
export const breadthOf = (profile: InterestProfile): number => profile.breadth ?? Object.keys(profile.authors).length;

/** 0–1: min(1, signals ÷ FOR_YOU.fullConfidenceSignals, breadth ÷ FOR_YOU.fullConfidenceBreadth). */
export function confidenceOf(profile: InterestProfile): number {
  const signals = Math.max(0, profile.signals) / FOR_YOU.fullConfidenceSignals;
  const breadth = Math.max(0, breadthOf(profile)) / FOR_YOU.fullConfidenceBreadth;
  return Math.min(1, signals, breadth);
}

export function affinityOf(profile: InterestProfile): Affinity {
  return {
    profile,
    maxAuthor: maxOf(profile.authors),
    maxCommunity: maxOf(profile.communities),
    maxTag: maxOf(profile.tags),
    maxTerm: maxOf(profile.terms),
    maxNetwork: maxOf(profile.network ?? {}),
    confidence: confidenceOf(profile),
  };
}

const ratio = (value: number | undefined, max: number) => (max > 0 && value !== undefined ? Math.min(1, Math.max(0, value / max)) : 0);

export type ForYouExclusion = "own" | "muted" | "not-interested" | "opened" | "liked" | "shown-too-often" | "below-reputation-floor";

/** Why a post is in the feed, for the report: the strongest reason it ranks where it does. */
export type ForYouSource = "followed" | "discovery" | "network" | "term" | "topic" | "hot";

export interface ForYouBreakdown {
  hot: HotBreakdown;
  topicMatch: number;
  termMatch: number;
  /** The post's words the profile knows, strongest first. */
  matchedTerms: string[];
  authorMatch: number;
  followed: boolean;
  /** The author's network strength (0–1; 0 when followed or not in the network). */
  networkMatch: number;
  confidence: number;
  interest: number;
  /** Hot's quality ^ α. */
  popularity: number;
  readQuality: number;
  discovery: number;
  /** The reader's response measure for the author (1 = not faded). */
  authorFade: number;
  /** Times shown and not opened before `asOf`. */
  impressions: number;
  seenFactor: number;
  score: number;
  /** Matches nothing in the profile and is well received: may fill an exploration slot. */
  explorable: boolean;
  /** On-profile, quiet, substantive, under its reader budget: may fill a discovery slot (boosted). */
  discoverable: boolean;
  source: ForYouSource;
  /** Why the post is left out, or null. */
  excluded: ForYouExclusion | null;
}

/**
 * How a ranked feed built on For you's rules differs: Shorts (src/domain/feed/shorts.ts) passes its own
 * freshness half-life to Hot. `priors` are the site's reading averages (`readPriors` over the
 * candidates; `rankForYou` computes them).
 */
export interface RankingOptions {
  halfLifeHours?: number;
  priors?: ReadPriors | null;
}

/** Whether a post has the substance discovery asks for: not an empty shell, and enough words or images. */
export const isSubstantive = (candidate: ForYouCandidate): boolean =>
  candidate.wordCount !== undefined &&
  !isEmptyShell(candidate.wordCount, candidate.imageCount ?? null) &&
  ((candidate.wordCount ?? 0) >= FOR_YOU.discovery.minWords || (candidate.imageCount ?? 0) >= FOR_YOU.discovery.minImages);

/** Distinct readers a quiet post may be shown to with the discovery boost: smaller for new (or unknown-age) accounts. */
export function readerBudget(candidate: ForYouCandidate, asOf: Date): number {
  const created = candidate.authorCreatedAt;
  const young = !created || asOf.getTime() - created.getTime() < FOR_YOU.discovery.newAuthorDays * 86_400_000;
  return young ? FOR_YOU.discovery.newAuthorBudget : FOR_YOU.discovery.readerBudget;
}

/** The term match: the candidate's words the profile knows, ratios summed and capped at 1 (FOR_YOU.terms.fullMatch). */
function termMatchOf(candidate: ForYouCandidate, affinity: Affinity): { match: number; terms: string[] } {
  const known = (candidate.terms ?? [])
    .map((word) => ({ word, value: ratio(affinity.profile.terms[word], affinity.maxTerm) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  const sum = known.reduce((total, { value }) => total + value, 0);
  return { match: Math.min(1, sum / FOR_YOU.terms.fullMatch), terms: known.map(({ word }) => word) };
}

/** The strongest profile match behind a post that is neither followed nor discovery: network, term, topic (or author), else Hot. */
function matchSourceOf(topicMatch: number, termMatch: number, authorMatch: number, networkMatch: number): ForYouSource {
  const network = FOR_YOU.networkWeight * networkMatch;
  const term = FOR_YOU.termWeight * termMatch;
  const topic = Math.max(FOR_YOU.topicWeight * topicMatch, FOR_YOU.authorWeight * authorMatch);
  if (network > 0 && network >= term && network >= topic) return "network";
  if (term > 0 && term >= FOR_YOU.topicWeight * topicMatch) return "term";
  return topicMatch > 0 || authorMatch > 0 ? "topic" : "hot";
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
  const { profile, confidence } = affinity;
  const followed = viewer.followed?.has(candidate.author) ?? false;
  const authorMatch = ratio(profile.authors[candidate.author], affinity.maxAuthor);
  const communityMatch = candidate.community ? ratio(profile.communities[candidate.community], affinity.maxCommunity) : 0;
  const tagMatch = Math.max(0, ...candidate.tags.map((tag) => ratio(profile.tags[tag], affinity.maxTag)));
  const topicMatch = Math.max(communityMatch, tagMatch);
  const term = termMatchOf(candidate, affinity);
  const networkMatch = followed ? 0 : ratio(profile.network?.[candidate.author], affinity.maxNetwork);
  const interest =
    1 +
    confidence *
      (FOR_YOU.topicWeight * topicMatch +
        FOR_YOU.termWeight * term.match +
        FOR_YOU.authorWeight * authorMatch +
        FOR_YOU.networkWeight * networkMatch +
        (followed ? FOR_YOU.followWeight : 0));
  const popularity = hot.quality ** (1 - confidence * (1 - FOR_YOU.popularity.minExponent));
  const read = readQuality(candidate, options.priors ?? null) ** confidence;
  const fade = authorFade(profile, candidate.author, followed);
  const impressions = seen && !seen.opened ? Math.max(0, seen.impressions) : 0;
  const seenFactor = FOR_YOU.seen.demotion ** impressions;
  const readers = Math.max(0, candidate.readers ?? 0);
  const budget = readerBudget(candidate, asOf);
  const discoverable =
    confidence > 0 &&
    !followed &&
    Math.max(topicMatch, term.match, networkMatch) >= FOR_YOU.discovery.minMatch &&
    hot.quality < FOR_YOU.exploration.minQuality &&
    hot.penalty === 1 &&
    readers < budget &&
    isSubstantive(candidate) &&
    candidate.authorReputation != null &&
    candidate.authorReputation >= CONTENT_FLOOR.minReputation;
  const discovery = discoverable ? 1 + confidence * FOR_YOU.discovery.boost * (1 - readers / budget) : 1;
  const belowFloor = candidate.authorReputation != null && candidate.authorReputation < CONTENT_FLOOR.minReputation && !followed;
  const excluded: ForYouExclusion | null =
    candidate.author === viewer.account
      ? "own"
      : viewer.muted.has(candidate.author)
        ? "muted"
        : seen?.notInterested
          ? "not-interested"
          : seen?.opened
            ? "opened"
            : seen?.liked
              ? "liked"
              : impressions >= FOR_YOU.seen.dropAfter
                ? "shown-too-often"
                : belowFloor
                  ? "below-reputation-floor"
                  : null;
  const source: ForYouSource = followed ? "followed" : discoverable ? "discovery" : matchSourceOf(topicMatch, term.match, authorMatch, networkMatch);
  return {
    hot,
    topicMatch,
    termMatch: term.match,
    matchedTerms: term.terms,
    authorMatch,
    followed,
    networkMatch,
    confidence,
    interest,
    popularity,
    readQuality: read,
    discovery,
    authorFade: fade,
    impressions,
    seenFactor,
    score: interest * popularity * hot.penalty * hot.freshness * read * discovery * fade * seenFactor,
    explorable:
      topicMatch === 0 && authorMatch === 0 && term.match === 0 && networkMatch === 0 && !followed && hot.quality >= FOR_YOU.exploration.minQuality,
    discoverable,
    source,
    excluded,
  };
}

/** The ranked candidates (exclusions removed), best first, newer id first on ties, and the pools the pager's slots pick from. */
export interface ForYouRanking {
  ranked: Ranked[];
  explorable: ReadonlySet<number>;
  discoverable?: ReadonlySet<number>;
  followed?: ReadonlySet<number>;
}

/** The UTC day of a post, for the one-discovery-post-per-author-per-day rule. */
const dayOf = (date: Date) => Math.floor(date.getTime() / 86_400_000);

/**
 * Every candidate's breakdown, with the discovery rule applied across candidates: an author gets the
 * discovery boost (and a discovery slot) for at most ONE post per day, their best; a farm of posts or
 * of accounts cannot buy more first impressions than one each.
 */
export function explainAll(
  candidates: readonly ForYouCandidate[],
  affinity: Affinity,
  seen: ReadonlyMap<number, SeenStats>,
  viewer: ForYouViewer,
  asOf: Date,
  options: RankingOptions = {},
): Map<number, ForYouBreakdown> {
  const priors = options.priors === undefined ? readPriors(candidates) : options.priors;
  const all = new Map<number, ForYouBreakdown>();
  for (const candidate of candidates) all.set(candidate.id, explainForYou(candidate, affinity, seen.get(candidate.id), viewer, asOf, { ...options, priors }));
  const boosted = candidates
    .filter(({ id }) => {
      const breakdown = all.get(id);
      return breakdown?.discoverable && !breakdown.excluded;
    })
    .sort((a, b) => (all.get(b.id)?.score ?? 0) - (all.get(a.id)?.score ?? 0) || b.id - a.id);
  const taken = new Set<string>();
  for (const candidate of boosted) {
    const key = `${candidate.author}:${dayOf(candidate.createdAt)}`;
    if (!taken.has(key)) {
      taken.add(key);
      continue;
    }
    const breakdown = all.get(candidate.id);
    if (!breakdown) continue;
    all.set(candidate.id, {
      ...breakdown,
      score: breakdown.score / breakdown.discovery,
      discovery: 1,
      discoverable: false,
      source: matchSourceOf(breakdown.topicMatch, breakdown.termMatch, breakdown.authorMatch, breakdown.networkMatch),
    });
  }
  return all;
}

const isFresh = (createdAt: Date | undefined, asOf: Date) =>
  createdAt !== undefined && asOf.getTime() - createdAt.getTime() < FOR_YOU.followed.maxAgeHours * 3_600_000;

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
  const discoverable = new Set<number>();
  const followed = new Set<number>();
  const createdAt = new Map(candidates.map((candidate) => [candidate.id, candidate.createdAt]));
  for (const [id, breakdown] of explainAll(candidates, affinity, seen, viewer, asOf, options)) {
    if (breakdown.excluded) continue;
    ranked.push({ id, score: breakdown.score });
    if (breakdown.explorable) explorable.add(id);
    if (breakdown.discoverable) discoverable.add(id);
    // Off or cold (no profile): Hot order, no followed slots either.
    if (breakdown.followed && affinity.confidence > 0 && isFresh(createdAt.get(id), asOf)) followed.add(id);
  }
  ranked.sort((a, b) => b.score - a.score || b.id - a.id);
  return { ranked, explorable, discoverable, followed };
}

// ---------------------------------------------------------------------------------------------
// Paging: the ranked order with pick slots, then the public caps.

/**
 * Where a For-you scroll stands, carried in the cursor. Keysets, not offsets, so a profile rebuilt
 * between pages (a like, a save) moves a few posts without repeating or skipping the rest.
 * - `after`: the last post of the ranked order consumed;
 * - `pulled`: posts shown in pick slots that the ranked order has not reached yet (skipped when it does);
 * - `position`: slots consumed so far (decides each slot's kind);
 * - `deferred`, `recent`: the caps' state (`CapCursor`).
 */
export interface ForYouCursorState {
  after: Ranked | null;
  pulled: number[];
  position: number;
  deferred: number[];
  recent: number[];
}

export const START_FOR_YOU: ForYouCursorState = { after: null, pulled: [], position: 0, deferred: [], recent: [] };

/** The kinds of pick slot. */
export type ForYouSlot = "exploration" | "discovery" | "followed";

export interface ForYouPageItem {
  id: number;
  /** The pick slot it was shown in, or null for the ranked order. */
  slot: ForYouSlot | null;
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

/** The kind of pick slot at a position (0-based), or null. Exploration first, then discovery, then followed. */
export function slotAt(position: number): ForYouSlot | null {
  const slot = position + 1;
  if (slot % FOR_YOU.exploration.every === 0) return "exploration";
  if (slot % FOR_YOU.discovery.every === FOR_YOU.discovery.at) return "discovery";
  if (slot % FOR_YOU.followed.every === FOR_YOU.followed.at) return "followed";
  return null;
}

/**
 * The next `count` posts. First the remaining order is laid out: the ranked posts after
 * `cursor.after` (minus those already pulled), each pick slot (`slotAt`) taken by the best post of
 * its pool still waiting; then `capPage` (unchanged) applies the caps to that sequence. What the caps
 * consumed is mapped back onto the ranked keyset, so the whole state is in the cursor and pages of
 * any size give one sequence.
 */
export function forYouPage(
  ranking: ForYouRanking,
  keys: ReadonlyMap<number, CapKey>,
  cursor: ForYouCursorState,
  count: number,
): ForYouPagerPage {
  const { ranked } = ranking;
  const byId = new Map(ranked.map((item) => [item.id, item]));
  const pulled = new Set(cursor.pulled.filter((id) => byId.has(id)));
  const deferredIds = cursor.deferred.filter((id) => byId.has(id));
  const remaining = rankedAfter(ranked, cursor.after).filter((item) => !pulled.has(item.id) && !deferredIds.includes(item.id));

  // Lay out the remaining order with pick slots.
  const pools: Record<ForYouSlot, { items: Ranked[]; next: number }> = {
    exploration: { items: remaining.filter((item) => ranking.explorable.has(item.id)), next: 0 },
    discovery: { items: remaining.filter((item) => ranking.discoverable?.has(item.id)), next: 0 },
    followed: { items: remaining.filter((item) => ranking.followed?.has(item.id)), next: 0 },
  };
  const sequence: { item: Ranked; slot: ForYouSlot | null }[] = [];
  const used = new Set<number>();
  let next = 0;
  let position = cursor.position;
  while (sequence.length < remaining.length) {
    while (next < remaining.length && used.has(remaining[next].id)) next += 1;
    const kind = slotAt(position);
    const pool = kind ? pools[kind] : null;
    if (pool) while (pool.next < pool.items.length && used.has(pool.items[pool.next].id)) pool.next += 1;
    const pick = pool && pool.next < pool.items.length ? pool.items[pool.next] : null;
    const item = pick ?? remaining[next];
    if (!item) break;
    used.add(item.id);
    // A post that comes up in its own place is not a pick.
    sequence.push({ item, slot: pick && item.id !== remaining[next]?.id ? kind : null });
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
  const nextPulled = new Set(pulled);
  for (const { item, slot } of consumed) {
    if (slot) nextPulled.add(item.id);
    else after = item;
  }
  const slotOf = new Map(sequence.flatMap(({ item, slot }) => (slot ? [[item.id, slot] as const] : [])));
  const stillAhead = [...nextPulled].filter((id) => {
    const item = byId.get(id);
    return item !== undefined && (after === null || rankedAfter([item], after).length > 0);
  });

  return {
    items: capped.items.map(({ id, deferred, forced }) => {
      const slot = slotOf.get(id) ?? null;
      return { id, slot, exploration: slot === "exploration", capDeferred: deferred, capForced: forced };
    }),
    cursor: {
      after,
      pulled: stillAhead.slice(-FOR_YOU.maxPulled),
      position: cursor.position + consumed.length,
      deferred: capped.cursor.deferred,
      recent: capped.cursor.recent,
    },
    hasMore: capped.hasMore,
  };
}

// ---------------------------------------------------------------------------------------------
// Fresh on reload: posts shown lately wait under "You're caught up".

/**
 * What the list knows at its clock beyond the stored reading events: the viewer's likes (our
 * index), the posts they marked "Not interested" (left out), and the posts the browser showed just before the list was asked for (`JUST_SHOWN`, the
 * impressions of its last batch that may not be stored yet). A just-shown post counts as shown at
 * `asOf` (at least once; never counted twice if its impression did arrive).
 */
export function withListFacts(
  seen: ReadonlyMap<number, SeenStats>,
  { liked = [], justShown = [], notInterested = [] }: { liked?: Iterable<number>; justShown?: Iterable<number>; notInterested?: Iterable<number> },
  asOf: Date,
): Map<number, SeenStats> {
  const out = new Map(seen);
  for (const id of liked) out.set(id, { ...(out.get(id) ?? { impressions: 0, opened: false }), liked: true });
  for (const id of notInterested) out.set(id, { ...(out.get(id) ?? { impressions: 0, opened: false }), notInterested: true });
  for (const id of justShown) {
    const known = out.get(id) ?? { impressions: 0, opened: false };
    out.set(id, { ...known, impressions: Math.max(1, known.impressions), lastShownAt: asOf });
  }
  return out;
}

/** Whether a post waits under "You're caught up": shown, not opened or liked, less than FOR_YOU.seen.holdBackHours before `asOf`. */
export function isHeldBack(seen: SeenStats | undefined, asOf: Date): boolean {
  if (!seen || seen.opened || seen.liked || !seen.lastShownAt) return false;
  const age = asOf.getTime() - seen.lastShownAt.getTime();
  return age >= 0 && age < FOR_YOU.seen.holdBackHours * 3_600_000;
}

/** The ranking split in two: the fresh posts, and those held back (shown lately), each with its own pick pools. */
export interface FreshSplit {
  fresh: ForYouRanking;
  caughtUp: ForYouRanking;
}

const poolOf = (pool: ReadonlySet<number> | undefined, keep: (id: number) => boolean) => new Set([...(pool ?? [])].filter(keep));

function rankingWhere(ranking: ForYouRanking, keep: (id: number) => boolean): ForYouRanking {
  return {
    ranked: ranking.ranked.filter(({ id }) => keep(id)),
    explorable: poolOf(ranking.explorable, keep),
    discoverable: poolOf(ranking.discoverable, keep),
    followed: poolOf(ranking.followed, keep),
  };
}

/**
 * Splits a ranking (exclusions already removed) into the fresh part and the held-back part
 * (`isHeldBack`). Nothing is held back without reading history (logged out, personalisation off,
 * no impressions yet): the fresh part is then the whole ranking, as before.
 */
export function splitFresh(ranking: ForYouRanking, seen: ReadonlyMap<number, SeenStats>, asOf: Date): FreshSplit {
  const held = new Set(ranking.ranked.filter(({ id }) => isHeldBack(seen.get(id), asOf)).map(({ id }) => id));
  return { fresh: rankingWhere(ranking, (id) => !held.has(id)), caughtUp: rankingWhere(ranking, (id) => held.has(id)) };
}

/** Which part of the list a page continues: the fresh posts, or those under "You're caught up". */
export type ForYouPhase = "fresh" | "caught-up";

/** Where a For-you list stands: its part, whether the divider was placed, and the pager's place in that part. */
export interface ForYouPlace {
  phase: ForYouPhase;
  /** The "You're caught up" divider has been placed (above the first held-back post shown). */
  divided: boolean;
  state: ForYouCursorState;
}

export const START_PLACE: ForYouPlace = { phase: "fresh", divided: false, state: START_FOR_YOU };

export interface ForYouFeedPageItem extends ForYouPageItem {
  /** Shown under "You're caught up" (held back: shown lately). */
  caughtUp: boolean;
}

export interface ForYouFeedPage {
  items: ForYouFeedPageItem[];
  place: ForYouPlace;
  hasMore: boolean;
  /** The first held-back post of this page when the divider goes above it, else null. */
  dividerBefore: number | null;
}

/**
 * The next `count` posts of the list: the fresh part through `forYouPage` (slots and caps as
 * always), and once it is exhausted the held-back part in the same page, continuing the slot
 * positions and the caps' window. Pages of any size give one sequence: no duplicates, no gaps, the
 * divider exactly once, above the first held-back post.
 */
export function forYouFeedPage(split: FreshSplit, keys: ReadonlyMap<number, CapKey>, place: ForYouPlace, count: number): ForYouFeedPage {
  const items: ForYouFeedPageItem[] = [];
  let current = place;
  if (current.phase === "fresh") {
    const page = forYouPage(split.fresh, keys, current.state, count);
    items.push(...page.items.map((item) => ({ ...item, caughtUp: false })));
    if (page.hasMore) return { items, place: { ...current, state: page.cursor }, hasMore: true, dividerBefore: null };
    current = {
      phase: "caught-up",
      divided: false,
      state: { ...START_FOR_YOU, position: page.cursor.position, recent: page.cursor.recent },
    };
    if (split.caughtUp.ranked.length === 0) return { items, place: current, hasMore: false, dividerBefore: null };
    if (items.length >= count) return { items, place: current, hasMore: true, dividerBefore: null };
  }
  const page = forYouPage(split.caughtUp, keys, current.state, count - items.length);
  const held = page.items.map((item) => ({ ...item, caughtUp: true }));
  const dividerBefore = !current.divided && held.length > 0 ? held[0].id : null;
  items.push(...held);
  return {
    items,
    place: { phase: "caught-up", divided: current.divided || held.length > 0, state: page.cursor },
    hasMore: page.hasMore,
    dividerBefore,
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
  /**
   * Every page of one scroll ranks with the first page's clock and reading history: events before
   * it count, later ones (the cards shown while scrolling this list) do not.
   */
  asOf: z.iso.datetime(),
  after: rankedSchema.nullable(),
  pulled: idList(FOR_YOU.maxPulled),
  position: z.number().int().nonnegative(),
  deferred: idList(CAPS.maxDeferred),
  recent: idList(CAPS.window - 1),
  /** The list's part (`ForYouPhase`; a cursor from before the split continues the fresh part). */
  phase: z.enum(["fresh", "caught-up"]).default("fresh"),
  divided: z.boolean().default(false),
  /** What the browser said it had just shown when the first page was asked for: part of the list's snapshot. */
  justShown: idList(FOR_YOU.seen.maxJustShown),
});

export type ForYouCursor = z.infer<typeof forYouCursorSchema>;

/**
 * Longest For-you cursor accepted: every id list at its maximum with 10-digit ids (pulled 40,
 * deferred 60, recent 19, just shown 30) is about 2,500 characters, over the other feeds'
 * FEED_CURSOR_MAX_LENGTH (post.ts).
 */
export const FOR_YOU_CURSOR_MAX_LENGTH = 4_096;

export function encodeForYouCursor(
  asOf: Date,
  state: ForYouCursorState,
  { phase = "fresh", divided = false, justShown = [] }: { phase?: ForYouPhase; divided?: boolean; justShown?: readonly number[] } = {},
): string {
  const cursor: ForYouCursor = {
    sort: "for-you",
    asOf: asOf.toISOString(),
    ...state,
    phase,
    divided,
    justShown: justShown.slice(0, FOR_YOU.seen.maxJustShown),
  };
  return toBase64Url(JSON.stringify(cursor));
}

/** The cursor, or null for anything malformed (= the first page). */
export function decodeForYouCursor(value: string | null | undefined): ForYouCursor | null {
  if (!value || value.length > FOR_YOU_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = forYouCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const cursorState = ({ after, pulled, position, deferred, recent }: ForYouCursor): ForYouCursorState => ({
  after,
  pulled,
  position,
  deferred,
  recent,
});

export const placeOf = (cursor: ForYouCursor): ForYouPlace => ({ phase: cursor.phase, divided: cursor.divided, state: cursorState(cursor) });

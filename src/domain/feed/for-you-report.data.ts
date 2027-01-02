import "server-only";

import { authorFade, EMPTY_PROFILE, withRelations, type InterestProfile } from "@/domain/interest-profile/interest-profile";
import { readInterestProfile } from "@/domain/interest-profile/interest-profile.data";
import { liveNetwork, readStoredNetwork } from "@/domain/interest-profile/network.data";
import { ALL_POSTS, HOT_WINDOW_DAYS } from "@/domain/post/post";
import { likedContentIds } from "@/domain/like/liked.data";
import { loadHotCandidates } from "@/domain/post/post.data";
import { seenStats } from "@/domain/reading/reading.data";
import { getDb } from "@/server/db";

import { CONTENT_FLOOR, rankHot } from "./feed";
import {
  affinityOf,
  explainAll,
  FOR_YOU,
  forYouFeedPage,
  forYouPage,
  isHeldBack,
  isSubstantive,
  rankForYou,
  readerBudget,
  splitFresh,
  START_FOR_YOU,
  START_PLACE,
  withListFacts,
  type Affinity,
  type ForYouBreakdown,
  type ForYouCandidate,
  type ForYouSlot,
  type SeenStats,
} from "./for-you";

/**
 * The offline For-you report (`pnpm feed:report --for-you`). Kept apart from for-you.data.ts, which
 * reads the session, so the job can load it outside Next.js. Payout is read here as a DIAGNOSTIC
 * only ("was this post hidden before?"), never by the ranking.
 */

/** What "hidden before" means in the report: any of these. */
export const HIDDEN = {
  /** Below this Hot rank among all candidates. */
  hotRank: 100,
  /** At most this many likes plus human repliers. */
  maxReactions: 2,
  /** Under this payout (milli-HBD: 1 HBD). */
  maxPayoutMilliHbd: 1_000,
} as const;

/** One line of the For-you report. */
export interface ForYouReportItem {
  rank: number;
  candidate: ForYouCandidate;
  title: string;
  breakdown: ForYouBreakdown;
  slot: ForYouSlot | null;
  capDeferred: boolean;
  capForced: boolean;
  /** Under "You're caught up": shown lately, held back after the fresh posts. */
  caughtUp: boolean;
  /** Rank in Hot over the same candidates (1-based). */
  hotRank: number;
  /** Rank under the previous For-you formula (interest without terms × Hot × seen). */
  oldRank: number;
  payoutMilliHbd: number;
  hidden: boolean;
}

/** What the report ranks for: a profile (from a fixture or the database), reading history, mutes and follows. */
export interface ForYouReportInput {
  account: string;
  profile: InterestProfile;
  /** Reading history (and likes) by mirror id; empty for a fixture without it. */
  seen?: Map<number, SeenStats>;
  /**
   * Simulate a reload: the first `n` posts of the list as it stands count as shown just now (as the
   * browser's just-shown note would say), and the report shows the list the reload would get.
   */
  reloadAfter?: number;
  muted?: readonly string[];
  following?: readonly string[];
  /** Follows in common per network author (the stored network's `overlap`), for the report only. */
  networkOverlap?: Record<string, number>;
}

export interface ForYouReportSummary {
  bySource: Record<string, number>;
  bySlot: Record<string, number>;
  /** Rows of the top N that the previous formula did not put in its top N. */
  newToTop: number;
  hidden: number;
  belowHotQuality: number;
  fewReactions: number;
  lowPayout: number;
  /** How many candidates each exclusion removed. */
  excluded: Record<string, number>;
  /** Among on-profile quiet posts: why they were not discoverable. */
  discoveryBlocked: Record<string, number>;
  discoverable: number;
  liftedAuthors: { author: string; affinity: number }[];
  fadedAuthors: { author: string; excess: number; factor: number }[];
  topTerms: { term: string; affinity: number }[];
  /** The reader's strongest network authors: strength (0–1) and follows in common. */
  networkAuthors: { author: string; strength: number; overlap: number | null }[];
  /** Candidates whose author is in the network (not followed), and how many of those are discoverable. */
  networkCandidates: number;
  networkDiscoverable: number;
  /** Rows of the top N by network authors (whatever their source tag). */
  networkInTop: number;
  /** What the seen rules did (fresh on reload, docs/RECOMMENDER.md "Fresh on reload"). */
  seenRules: {
    /** Candidates held back under "You're caught up" (shown in the last FOR_YOU.seen.holdBackHours). */
    heldBack: number;
    /** Of those, how many the top N would have shown without the hold. */
    heldFromTop: number;
    /** Back after their hold, in the fresh part with the seen factor (shown before, not opened). */
    returningDemoted: number;
    /** The rank the divider sits above in the top N, or null when it is not in it. */
    dividerAt: number | null;
    /** The simulated reload's size (`reloadAfter`), or null. */
    reloadAfter: number | null;
  };
}

/** The previous formula, for the "new to the top" comparison: 1 + confidence × (topic + 0.6 author), × Hot × seen. */
const oldScore = (breakdown: ForYouBreakdown) =>
  (1 + breakdown.confidence * (breakdown.topicMatch + 0.6 * breakdown.authorMatch)) * breakdown.hot.score * breakdown.seenFactor;

/** Why an on-profile quiet post is not discoverable (the first reason that applies). */
function discoveryBlock(candidate: ForYouCandidate, breakdown: ForYouBreakdown, asOf: Date): string | null {
  if (breakdown.discoverable || breakdown.excluded || breakdown.followed) return null;
  if (Math.max(breakdown.topicMatch, breakdown.termMatch, breakdown.networkMatch) < FOR_YOU.discovery.minMatch) return null;
  if (breakdown.hot.quality >= FOR_YOU.exploration.minQuality) return null;
  if (breakdown.hot.penalty < 1) return "penalised (automated, series, templated, chat)";
  if (!isSubstantive(candidate)) return "thin (shell or under the words/images floor)";
  if (candidate.authorReputation == null) return "reputation unknown";
  if (candidate.authorReputation < CONTENT_FLOOR.minReputation) return "below the reputation floor";
  if ((candidate.readers ?? 0) >= readerBudget(candidate, asOf)) return "reader budget used";
  return "author already has a discovery post that day";
}

const count = (map: Record<string, number>, key: string) => {
  map[key] = (map[key] ?? 0) + 1;
};

/**
 * The first `limit` posts of For you for `input`, as the feed would order them now (fresh posts,
 * then those held back under "You're caught up"), with each post's breakdown and the summaries,
 * for `pnpm feed:report`, not the UI. Reads the public mirror
 * directly; the profile comes from the caller. Also returns how long the ranking took in memory.
 */
export async function explainForYouFeed(input: ForYouReportInput, limit: number) {
  const asOf = new Date();
  const loadStarted = performance.now();
  const candidates = await loadHotCandidates(asOf, ALL_POSTS);
  const loadMs = performance.now() - loadStarted;
  const following = input.following ?? [];
  const profile = following.length > 0 ? withRelations(input.profile, { following, joined: [] }) : input.profile;
  const viewer = { account: input.account, muted: new Set(input.muted ?? []), followed: new Set(following) };
  const keys = new Map(candidates.map(({ id, author, community }) => [id, { author, community }]));
  const affinity: Affinity = affinityOf(profile);
  let seen = input.seen ?? new Map<number, SeenStats>();
  if (input.reloadAfter) {
    // The list as it stands now, its first `reloadAfter` posts then shown: what a reload gets.
    const before = forYouFeedPage(splitFresh(rankForYou(candidates, affinity, seen, viewer, asOf), seen, asOf), keys, START_PLACE, input.reloadAfter);
    seen = withListFacts(seen, { justShown: before.items.map(({ id }) => id) }, asOf);
  }
  const rankStarted = performance.now();
  const ranking = rankForYou(candidates, affinity, seen, viewer, asOf);
  const split = splitFresh(ranking, seen, asOf);
  const page = forYouFeedPage(split, keys, START_PLACE, limit);
  const rankMs = performance.now() - rankStarted;
  const withoutHold = new Set(forYouPage(ranking, keys, START_FOR_YOU, limit).items.map(({ id }) => id));

  const breakdowns = explainAll(candidates, affinity, seen, viewer, asOf);
  const hotRanks = new Map(rankHot(candidates, asOf).map(({ id }, index) => [id, index + 1]));
  const oldOrder = [...breakdowns.entries()]
    .filter(([, breakdown]) => !breakdown.excluded || breakdown.excluded === "below-reputation-floor")
    .map(([id, breakdown]) => ({ id, score: oldScore(breakdown) }))
    .sort((a, b) => b.score - a.score || b.id - a.id);
  const oldRanks = new Map(oldOrder.map(({ id }, index) => [id, index + 1]));
  const ids = page.items.map(({ id }) => id);
  const facts = await getDb().$queryRaw<{ id: number; title: string; payout: bigint }[]>`
    SELECT id, title, pending_payout_hbd + payout_hbd AS payout FROM content WHERE id = ANY(${ids}::int[])`;
  const factsById = new Map(facts.map((row) => [row.id, row]));
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  const items: ForYouReportItem[] = page.items.flatMap((item, index) => {
    const candidate = byId.get(item.id);
    const breakdown = breakdowns.get(item.id);
    if (!candidate || !breakdown) return [];
    const hotRank = hotRanks.get(item.id) ?? candidates.length;
    const payoutMilliHbd = Number(factsById.get(item.id)?.payout ?? 0);
    const hidden =
      hotRank > HIDDEN.hotRank || candidate.likes + candidate.humanRepliers <= HIDDEN.maxReactions || payoutMilliHbd < HIDDEN.maxPayoutMilliHbd;
    return [
      {
        rank: index + 1,
        candidate,
        title: factsById.get(item.id)?.title ?? "",
        breakdown,
        slot: item.slot,
        capDeferred: item.capDeferred,
        capForced: item.capForced,
        caughtUp: item.caughtUp,
        hotRank,
        oldRank: oldRanks.get(item.id) ?? oldOrder.length,
        payoutMilliHbd,
        hidden,
      },
    ];
  });

  const summary: ForYouReportSummary = {
    bySource: {},
    bySlot: {},
    newToTop: items.filter(({ oldRank }) => oldRank > limit).length,
    hidden: items.filter(({ hidden }) => hidden).length,
    belowHotQuality: items.filter(({ breakdown }) => breakdown.hot.quality < FOR_YOU.exploration.minQuality).length,
    fewReactions: items.filter(({ candidate }) => candidate.likes + candidate.humanRepliers <= HIDDEN.maxReactions).length,
    lowPayout: items.filter(({ payoutMilliHbd }) => payoutMilliHbd < HIDDEN.maxPayoutMilliHbd).length,
    excluded: {},
    discoveryBlocked: {},
    discoverable: 0,
    liftedAuthors: Object.entries(profile.authors)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([author, value]) => ({ author, affinity: value })),
    fadedAuthors: Object.entries(profile.fatigue)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([author, excess]) => ({ author, excess, factor: authorFade(profile, author, viewer.followed.has(author)) })),
    topTerms: Object.entries(profile.terms)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([term, value]) => ({ term, affinity: value })),
    networkAuthors: Object.entries(profile.network ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([author, strength]) => ({ author, strength, overlap: input.networkOverlap?.[author] ?? null })),
    networkCandidates: 0,
    networkDiscoverable: 0,
    networkInTop: items.filter(({ breakdown }) => breakdown.networkMatch > 0).length,
    seenRules: {
      heldBack: split.caughtUp.ranked.length,
      heldFromTop: split.caughtUp.ranked.filter(({ id }) => withoutHold.has(id)).length,
      returningDemoted: split.fresh.ranked.filter(({ id }) => {
        const stats = seen.get(id);
        return stats !== undefined && stats.impressions > 0 && !isHeldBack(stats, asOf);
      }).length,
      dividerAt: page.dividerBefore === null ? null : items.find(({ candidate }) => candidate.id === page.dividerBefore)?.rank ?? null,
      reloadAfter: input.reloadAfter ?? null,
    },
  };
  for (const { breakdown, slot } of items) {
    count(summary.bySource, slot === "exploration" ? "exploration" : breakdown.source);
    count(summary.bySlot, slot ?? "ranked");
  }
  for (const candidate of candidates) {
    const breakdown = breakdowns.get(candidate.id);
    if (!breakdown) continue;
    if (breakdown.excluded) count(summary.excluded, breakdown.excluded);
    if (breakdown.discoverable) summary.discoverable += 1;
    if (breakdown.networkMatch > 0) {
      summary.networkCandidates += 1;
      if (breakdown.discoverable && !breakdown.excluded) summary.networkDiscoverable += 1;
    }
    const block = discoveryBlock(candidate, breakdown, asOf);
    if (block) count(summary.discoveryBlocked, block);
  }
  return { asOf, candidates: candidates.length, loadMs, rankMs, items, summary };
}

/**
 * The stored profile and reading history of an account, for the report's `--account` mode. Never run
 * on real users' rows without their consent. `live` reads the network from HafSQL now (public follow
 * data) instead of the stored one, to see a network before the stream first refreshed it.
 */
export async function storedReportInput(account: string, { live = false }: { live?: boolean } = {}): Promise<ForYouReportInput> {
  const asOf = new Date();
  const windowStart = new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const [profile, seen, liked, network] = await Promise.all([
    readInterestProfile(account),
    seenStats(account, windowStart, asOf),
    likedContentIds(account, windowStart, asOf),
    live ? liveNetwork(account, asOf) : readStoredNetwork(account),
  ]);
  return {
    account,
    profile: { ...(profile ?? EMPTY_PROFILE), network: network.authors },
    seen: withListFacts(seen, { liked }, asOf),
    networkOverlap: network.overlap,
  };
}

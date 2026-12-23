import "server-only";

import { connection } from "next/server";

import {
  EMPTY_PROFILE,
  withRelations,
  type InterestProfile,
} from "@/domain/interest-profile/interest-profile";
import { ensureInterestProfile, readInterestProfile } from "@/domain/interest-profile/interest-profile.data";
import { ALL_POSTS, HOT_WINDOW_DAYS, POST_PAGE_SIZE } from "@/domain/post/post";
import { getHotCandidates, getPostSummariesByIds, loadHotCandidates } from "@/domain/post/post.data";
import { getPersonalise, seenStats } from "@/domain/reading/reading.data";
import { getSession } from "@/domain/session/session.data";
import { joinedWithPending } from "@/domain/viewer/viewer";
import { pendingActions, readJoined } from "@/domain/viewer/viewer.data";
import { createLogger } from "@/server/logger";

import { followedAuthors, type FollowGraph } from "./following";
import { readFollowGraph } from "./following.data";
import {
  affinityOf,
  cursorState,
  decodeForYouCursor,
  encodeForYouCursor,
  explainForYou,
  forYouMode,
  forYouPage,
  rankForYou,
  START_FOR_YOU,
  type ForYouBreakdown,
  type ForYouCandidate,
  type ForYouFeedResult,
  type ForYouViewer,
  type SeenStats,
} from "./for-you";

/**
 * The For-you feed's DAL (the rules are in for-you.ts). Per user and never cached across requests:
 * the session is read here, and the result goes straight to the page or the Load-more action.
 *
 * One request reads:
 * - the candidates: the public Hot snapshot of the home feed (`getHotCandidates`, cached 30 s and
 *   shared by everyone, public data only);
 * - from our database, per user: the stored interest profile (primary key), the personalisation
 *   preference (primary key) and the reading history of the candidate window (`seenStats`, by the
 *   (account, created_at) index), in parallel; then the page's cards by id;
 * - the follow graph and joined communities (HafSQL, already cached per account for the Following
 *   feed and the navigation), and the viewer's pending actions. A HafSQL failure leaves follows,
 *   joins and mutes out; the feed still works.
 * The first visit builds the profile in the request (a few indexed queries); afterwards the ingest's
 * `profiles` stream keeps it current.
 */

const log = createLogger("for-you");

const EMPTY_GRAPH: FollowGraph = { following: [], muted: [] };

/** What a request knows about the viewer, gathered in parallel. */
interface ViewerFacts {
  personalise: boolean;
  profile: InterestProfile;
  seen: Map<number, SeenStats>;
  viewer: ForYouViewer;
}

async function viewerFacts(account: string, asOf: Date): Promise<ViewerFacts> {
  const windowStart = new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const [personalise, stored, seen, graph, joined, pending] = await Promise.all([
    getPersonalise(account),
    readInterestProfile(account),
    seenStats(account, windowStart, asOf),
    readFollowGraph(account).catch((error: unknown) => {
      log.info(`follow graph unavailable: ${error instanceof Error ? error.name : "unknown"}`);
      return EMPTY_GRAPH;
    }),
    readJoined(account).catch(() => []),
    pendingActions(account).catch(() => []),
  ]);
  const viewer = { account, muted: new Set(graph.muted) };
  if (!personalise) return { personalise, profile: EMPTY_PROFILE, seen: new Map(), viewer };
  const profile = stored ?? (await ensureInterestProfile(account, asOf));
  return {
    personalise,
    profile: withRelations(profile, { following: followedAuthors(graph, pending), joined: joinedWithPending(joined, pending) }),
    seen,
    viewer,
  };
}

/**
 * One page of the logged-in user's For-you feed after `cursor` (null for the first page), or
 * `not-logged-in`. Every page of one scroll uses the first page's clock (`asOf`) for freshness and
 * for the reading history it reads, so posts shown while scrolling do not reshuffle later pages.
 */
export async function getForYouFeed(cursor: string | null): Promise<ForYouFeedResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const after = decodeForYouCursor(cursor);
  const asOf = after ? new Date(after.asOf) : new Date();
  const [snapshot, facts] = await Promise.all([getHotCandidates(ALL_POSTS), viewerFacts(session.account, asOf)]);
  const affinity = affinityOf(facts.profile);
  const ranking = rankForYou(snapshot.candidates, affinity, facts.seen, facts.viewer, asOf);
  const keys = new Map(snapshot.candidates.map(({ id, author, community }) => [id, { author, community }]));
  const page = forYouPage(ranking, keys, after ? cursorState(after) : START_FOR_YOU, POST_PAGE_SIZE);
  return {
    status: "ok",
    mode: forYouMode(facts.personalise, facts.profile),
    page: {
      posts: await getPostSummariesByIds(page.items.map(({ id }) => id), asOf),
      nextCursor: page.hasMore ? encodeForYouCursor(asOf, page.cursor) : null,
      asOf: asOf.toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The offline report (`pnpm feed:report --for-you`)

/** One line of the For-you report. */
export interface ForYouReportItem {
  rank: number;
  candidate: ForYouCandidate;
  breakdown: ForYouBreakdown;
  exploration: boolean;
  capDeferred: boolean;
  capForced: boolean;
}

/** What the report ranks for: a profile (from a fixture or the database), reading history and mutes. */
export interface ForYouReportInput {
  account: string;
  profile: InterestProfile;
  /** Reading history by mirror id; empty for a fixture without it. */
  seen?: Map<number, SeenStats>;
  muted?: readonly string[];
}

/**
 * The first `limit` posts of For you for `input`, as the feed would order them now, with each
 * post's breakdown, for `pnpm feed:report`, not the UI. Reads the public mirror directly; the
 * profile comes from the caller. Also returns how long the ranking took in memory.
 */
export async function explainForYouFeed(
  input: ForYouReportInput,
  limit: number,
): Promise<{ asOf: Date; candidates: number; loadMs: number; rankMs: number; items: ForYouReportItem[] }> {
  const asOf = new Date();
  const loadStarted = performance.now();
  const candidates = await loadHotCandidates(asOf, ALL_POSTS);
  const loadMs = performance.now() - loadStarted;
  const rankStarted = performance.now();
  const viewer = { account: input.account, muted: new Set(input.muted ?? []) };
  const seen = input.seen ?? new Map<number, SeenStats>();
  const affinity = affinityOf(input.profile);
  const ranking = rankForYou(candidates, affinity, seen, viewer, asOf);
  const keys = new Map(candidates.map(({ id, author, community }) => [id, { author, community }]));
  const page = forYouPage(ranking, keys, START_FOR_YOU, limit);
  const rankMs = performance.now() - rankStarted;
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const items = page.items.flatMap((item, index) => {
    const candidate = byId.get(item.id);
    if (!candidate) return [];
    return [
      {
        rank: index + 1,
        candidate,
        breakdown: explainForYou(candidate, affinity, seen.get(candidate.id), viewer, asOf),
        exploration: item.exploration,
        capDeferred: item.capDeferred,
        capForced: item.capForced,
      },
    ];
  });
  return { asOf, candidates: candidates.length, loadMs, rankMs, items };
}

/** The stored profile and reading history of an account, for the report's `--account` mode. Never run on real users' rows without their consent. */
export async function storedReportInput(account: string): Promise<ForYouReportInput> {
  const asOf = new Date();
  const [profile, seen] = await Promise.all([
    readInterestProfile(account),
    seenStats(account, new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000), asOf),
  ]);
  return { account, profile: profile ?? EMPTY_PROFILE, seen };
}

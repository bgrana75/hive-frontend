import "server-only";

import { connection } from "next/server";

import {
  EMPTY_PROFILE,
  withRelations,
  type InterestProfile,
} from "@/domain/interest-profile/interest-profile";
import { ensureInterestProfile, readInterestProfile } from "@/domain/interest-profile/interest-profile.data";
import { ALL_POSTS, HOT_WINDOW_DAYS, POST_PAGE_SIZE } from "@/domain/post/post";
import { getHotCandidates, getPostSummariesByIds } from "@/domain/post/post.data";
import { getPersonalise, seenStats } from "@/domain/reading/reading.data";
import { getSession } from "@/domain/session/session.data";
import { joinedWithPending } from "@/domain/viewer/viewer";
import { pendingActions, readJoined } from "@/domain/viewer/viewer.data";
import { createLogger } from "@/server/logger";

import { followedAuthors, mutedAccounts, type FollowGraph } from "./following";
import { readFollowGraph } from "./following.data";
import {
  affinityOf,
  cursorState,
  decodeForYouCursor,
  encodeForYouCursor,
  forYouMode,
  forYouPage,
  rankForYou,
  START_FOR_YOU,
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
 *   shared by everyone, public data only): every public post of the last HOT_WINDOW_DAYS, with the
 *   discovery facts (length, author reputation and age, stored words, anonymous reading counts), so
 *   quiet posts, followed authors' posts and posts matching the reader's terms are all candidates
 *   without a per-user query;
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
export interface ViewerFacts {
  personalise: boolean;
  profile: InterestProfile;
  seen: Map<number, SeenStats>;
  viewer: ForYouViewer;
}

/**
 * The viewer's profile (with follows and joins), reading history of the last HOT_WINDOW_DAYS and
 * mutes, for a feed ranked by For you's rules: For you, and Shorts (src/domain/video/short-feed.data.ts).
 */
export async function viewerFacts(account: string, asOf: Date): Promise<ViewerFacts> {
  const [personal, graph, joined, pending] = await Promise.all([
    personalFacts(account, asOf),
    readFollowGraph(account).catch((error: unknown) => {
      log.info(`follow graph unavailable: ${error instanceof Error ? error.name : "unknown"}`);
      return EMPTY_GRAPH;
    }),
    readJoined(account).catch(() => []),
    pendingActions(account).catch(() => []),
  ]);
  const following = followedAuthors(graph, pending);
  const viewer = { account, muted: mutedAccounts(graph), followed: new Set(following) };
  if (!personal) return { personalise: true, profile: EMPTY_PROFILE, seen: new Map(), viewer };
  if (!personal.personalise) return { personalise: false, profile: EMPTY_PROFILE, seen: new Map(), viewer };
  return {
    personalise: true,
    profile: withRelations(personal.profile, { following, joined: joinedWithPending(joined, pending) }),
    seen: personal.seen,
    viewer,
  };
}

/**
 * The viewer's own rows in our database: preference, profile (built on the first visit), reading
 * history. Null when any of them cannot be read (a table not migrated yet, a database error): the
 * feed then falls back to Hot with exploration, never an error page.
 */
async function personalFacts(account: string, asOf: Date): Promise<{ personalise: boolean; profile: InterestProfile; seen: Map<number, SeenStats> } | null> {
  try {
    const windowStart = new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000);
    const [personalise, stored, seen] = await Promise.all([getPersonalise(account), readInterestProfile(account), seenStats(account, windowStart, asOf)]);
    if (!personalise) return { personalise, profile: EMPTY_PROFILE, seen: new Map() };
    return { personalise, profile: stored ?? (await ensureInterestProfile(account, asOf)), seen };
  } catch (error) {
    log.info(`personal data unavailable, showing Hot: ${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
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

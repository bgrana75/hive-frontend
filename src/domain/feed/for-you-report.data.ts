import "server-only";

import { EMPTY_PROFILE, type InterestProfile } from "@/domain/interest-profile/interest-profile";
import { readInterestProfile } from "@/domain/interest-profile/interest-profile.data";
import { ALL_POSTS, HOT_WINDOW_DAYS } from "@/domain/post/post";
import { loadHotCandidates } from "@/domain/post/post.data";
import { seenStats } from "@/domain/reading/reading.data";

import { affinityOf, explainForYou, forYouPage, rankForYou, START_FOR_YOU, type ForYouBreakdown, type ForYouCandidate, type SeenStats } from "./for-you";

/**
 * The offline For-you report (`pnpm feed:report --for-you`). Kept apart from for-you.data.ts, which
 * reads the session, so the job can load it outside Next.js.
 */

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

import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { savedStates } from "@/domain/bookmark/bookmark.data";
import type { CommunitySummary } from "@/domain/community/community";
import { getCommunitySummaries } from "@/domain/community/community.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";
import { createLogger } from "@/server/logger";

import { viewerTag } from "./pending-action.data";
import {
  voteTargetKey,
  joinedWithPending,
  MAX_JOINED_COMMUNITIES,
  withPendingFlags,
  withPendingVotes,
  type PendingActionRecord,
  type ViewerState,
  type ViewerStateRequest,
  type ViewerVote,
} from "./viewer";

/**
 * The viewer-state DAL (see viewer.ts for the sources and the degraded mode): the viewer's votes,
 * follows and community subscriptions for a page, from HafSQL, cached briefly per viewer and
 * target list, with their pending actions from our database on top (pending-action.data.ts).
 * Request-time and per user (it reads the session), so never part of a cached page.
 */

const log = createLogger("viewer");

/** HafSQL reads here are small and optional: a short timeout and no retry, so a slow node degrades the buttons, not the page. */
const READ_OPTIONS = { timeoutMs: 3_000, maxAttempts: 1 } as const;
/** Per viewer and target list; a just-made action is covered by the pending overlay, so this may lag. */
const VIEWER_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 120 } as const;

async function readVotes(account: string, targets: readonly { author: string; permlink: string }[]): Promise<Record<string, ViewerVote | null>> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  // hive_votes_view by its unique (voter, author, permlink) index; measured 170–190 ms for 40 items.
  const rows = await hafsql.query<{ author: string; permlink: string; percent: number; rshares: string }>(
    `SELECT v.author, v.permlink, v.percent, v.rshares
     FROM hivemind_app.hive_votes_view v
     JOIN unnest($2::text[], $3::text[]) AS k(author, permlink) ON v.author = k.author AND v.permlink = k.permlink
     WHERE v.voter = $1`,
    [account, targets.map(({ author }) => author), targets.map(({ permlink }) => permlink)],
    READ_OPTIONS,
  );
  const votes: Record<string, ViewerVote | null> = Object.fromEntries(targets.map(({ author, permlink }) => [voteTargetKey(author, permlink), null]));
  for (const row of rows) {
    votes[voteTargetKey(row.author, row.permlink)] = row.percent === 0 ? null : { weight: row.percent, rshares: Number(row.rshares) };
  }
  return votes;
}

async function readFollows(account: string, names: readonly string[]): Promise<Record<string, boolean>> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  // hivemind_app.follows by its unique (follower, following) index; 185 ms for 40 authors.
  const rows = await hafsql.query<{ following_name: string }>(
    `SELECT following_name FROM hafsql.follows WHERE follower_name = $1 AND following_name = ANY($2::text[])`,
    [account, [...names]],
    READ_OPTIONS,
  );
  const followed = new Set(rows.map(({ following_name: name }) => name));
  return Object.fromEntries(names.map((name) => [name, followed.has(name)]));
}

async function readCommunities(account: string, names: readonly string[]): Promise<Record<string, boolean>> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  // hive_subscriptions by its unique (account_id, community_id) index; 170 ms.
  const rows = await hafsql.query<{ community_name: string }>(
    `SELECT community_name FROM hafsql.community_subs WHERE account_name = $1 AND community_name = ANY($2::text[])`,
    [account, [...names]],
    READ_OPTIONS,
  );
  const joined = new Set(rows.map(({ community_name: name }) => name));
  return Object.fromEntries(names.map((name) => [name, joined.has(name)]));
}

/** A part HafSQL could not answer is null; it never fails the others. */
async function orUnknown<T>(part: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    log.info(`${part} unavailable: ${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
}

/** The viewer's unexpired pending actions (votes, follows, joins); also read by the Following feed. */
export async function pendingActions(account: string): Promise<PendingActionRecord[]> {
  const rows = await getDb().pendingAction.findMany({
    where: { account, expiresAt: { gt: new Date() } },
    select: { kind: true, target: true, value: true },
  });
  return rows.flatMap((row) => (row.kind === "vote" || row.kind === "follow" || row.kind === "community" ? [{ ...row, kind: row.kind }] : []));
}

const sorted = <T>(items: readonly T[], key: (item: T) => string) => [...items].sort((a, b) => key(a).localeCompare(key(b)));

export type ViewerStateResult = { status: "ok"; state: ViewerState } | { status: "not-logged-in" | "rate-limited" };

/**
 * The viewer's state for the items, authors and communities of a page. The account is the
 * session's. Each part is read only when asked for, in parallel (the HafSQL pool has 5 slots).
 */
export async function getViewerState(request: ViewerStateRequest): Promise<ViewerStateResult> {
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const { account } = session;
  if (!(await hitRateLimit("viewerState", `account:${account}`)).allowed) return { status: "rate-limited" };
  const votes = sorted(request.votes, ({ author, permlink }) => voteTargetKey(author, permlink));
  const follows = [...new Set(request.follows)].sort();
  const communities = [...new Set(request.communities)].sort();
  const [voteRead, followRead, communityRead, saveRead, pending, notifications] = await Promise.all([
    votes.length > 0 ? orUnknown("votes", () => readVotes(account, votes)) : {},
    follows.length > 0 ? orUnknown("follows", () => readFollows(account, follows)) : {},
    communities.length > 0 ? orUnknown("communities", () => readCommunities(account, communities)) : {},
    request.saves?.length ? orUnknown("saves", () => savedStates(account, request.saves ?? [])) : {},
    pendingActions(account).catch(() => []),
    // Imported here: the notification DAL reads the follow graph, whose module imports this one.
    request.notifications
      ? orUnknown("notifications", async () => (await import("@/domain/notification/notification.data")).getUnreadNotificationCount(account))
      : null,
  ]);
  return {
    status: "ok",
    state: {
      votes: voteRead && withPendingVotes(voteRead, pending),
      follows: followRead && withPendingFlags(followRead, pending, "follow"),
      communities: communityRead && withPendingFlags(communityRead, pending, "community"),
      ...(request.saves?.length ? { saves: saveRead } : {}),
      ...(request.notifications ? { notifications } : {}),
    },
  };
}

/** The communities the account joined (HafSQL, cached briefly per viewer), newest first; also read by the For-you feed. Throws when HafSQL fails. */
export async function readJoined(account: string): Promise<string[]> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  // hive_subscriptions by account (docs/HAFSQL_NOTES.md §3: 168 ms); newest first, bounded.
  const rows = await hafsql.query<{ community_name: string }>(
    `SELECT community_name FROM hafsql.community_subs WHERE account_name = $1 ORDER BY created_at DESC LIMIT $2`,
    [account, MAX_JOINED_COMMUNITIES],
    READ_OPTIONS,
  );
  return rows.map(({ community_name: name }) => name);
}

export type ViewerCommunitiesResult =
  | { status: "ok"; communities: CommunitySummary[] }
  | { status: "not-logged-in" | "rate-limited" | "unavailable" };

/**
 * The communities the viewer joined (the "Your communities" lists: the left navigation and the
 * directory), by title: HafSQL's subscriptions, cached briefly per viewer like the page state,
 * with their pending joins and leaves on top, and titles from our community mirror.
 */
export async function getViewerCommunities(): Promise<ViewerCommunitiesResult> {
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const { account } = session;
  if (!(await hitRateLimit("viewerState", `account:${account}`)).allowed) return { status: "rate-limited" };
  const [joined, pending] = await Promise.all([
    orUnknown("joined", () => readJoined(account)),
    pendingActions(account).catch(() => []),
  ]);
  if (!joined) return { status: "unavailable" };
  return { status: "ok", communities: await getCommunitySummaries(joinedWithPending(joined, pending)) };
}

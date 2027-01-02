import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

import { savedStates } from "@/domain/bookmark/bookmark.data";
import { notInterestedStates } from "@/domain/not-interested/not-interested.data";
import type { CommunitySummary } from "@/domain/community/community";
import { getCommunitySummaries, readChainSubscriptions, readSubscriptions } from "@/domain/community/community.data";
import { contentKey, PAYOUT_WINDOW_DAYS } from "@/domain/content/content";
import { getContentPreferences } from "@/domain/content/content-preference.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getSession } from "@/domain/session/session.data";
import { FALLBACK_CACHE_LIFE } from "@/domain/source/source";
import { REFUSED, refusable, shortenOnFallback, unlessRefused, type Refused } from "@/domain/source/source.data";
import { chainTimeSchema } from "@/lib/hive-time";
import { getDb } from "@/server/db";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";
import { createLogger } from "@/server/logger";
import { expectedRefusal } from "@/server/refusal";

import { viewerTag } from "./pending-action.data";
import {
  isPendingKind,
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

async function readVotes(account: string, targets: readonly { author: string; permlink: string }[]): Promise<Record<string, ViewerVote | null> | null> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.votes", () => readVotesNow(account, targets), null);
}

async function readVotesNow(account: string, targets: readonly { author: string; permlink: string }[]): Promise<Record<string, ViewerVote | null> | null> {
  const { value: votes, source } = await readWithFallback<Map<string, ViewerVote | null> | null>({
    name: "viewer.votes",
    budget: "viewer",
    // hive_votes_view by its unique (voter, author, permlink) index; measured 170–190 ms for 40 items.
    primary: async () => {
      const rows = await hafsql.query<{ author: string; permlink: string; percent: number; rshares: string }>(
        `SELECT v.author, v.permlink, v.percent, v.rshares
         FROM hivemind_app.hive_votes_view v
         JOIN unnest($2::text[], $3::text[]) AS k(author, permlink) ON v.author = k.author AND v.permlink = k.permlink
         WHERE v.voter = $1`,
        [account, targets.map(({ author }) => author), targets.map(({ permlink }) => permlink)],
        READ_OPTIONS,
      );
      return new Map(rows.map((row) => [voteTargetKey(row.author, row.permlink), row.percent === 0 ? null : { weight: row.percent, rshares: Number(row.rshares) }]));
    },
    fallback: async () => {
      const recent = unlessRefused("viewer.chainVotes", await readChainVotes(account));
      return recent.complete ? recent.votes : null;
    },
  });
  shortenOnFallback(source);
  if (votes === null) return null;
  return Object.fromEntries(targets.map(({ author, permlink }) => [voteTargetKey(author, permlink), votes.get(voteTargetKey(author, permlink)) ?? null]));
}

/** Operations read from the account's history for the fallback: the node's maximum per call. */
const VOTE_HISTORY_LIMIT = 1_000;
/** `operation_filter_low` / `_high` bits: vote_operation (id 0) and effective_comment_vote_operation (id 72). */
const VOTE_HISTORY_FILTER = { operation_filter_low: 1, operation_filter_high: 1 << (72 - 64) } as const;

const voteHistorySchema = z.object({
  history: z.array(
    z.tuple([
      z.number(),
      z.object({
        timestamp: chainTimeSchema,
        op: z.discriminatedUnion("type", [
          z.object({ type: z.literal("vote_operation"), value: z.object({ voter: z.string(), author: z.string(), permlink: z.string(), weight: z.number().int() }) }),
          z.object({
            type: z.literal("effective_comment_vote_operation"),
            value: z.object({ voter: z.string(), author: z.string(), permlink: z.string(), rshares: z.union([z.number(), z.string()]).transform(Number) }),
          }),
        ]),
      }),
    ]),
  ),
});

/**
 * The viewer's own recent votes from a Hive API node (the fallback for `readVotes`): the newest
 * VOTE_HISTORY_LIMIT vote operations of their account history (votes they cast and received; theirs
 * kept), the weight from the vote and the rshares from the chain's effective vote. `complete` when
 * the window holds every vote that can still be on a pending post: the whole history, or a window
 * reaching back further than the payout window. Otherwise the part stays unknown, never "not voted".
 * Cached per viewer, so a page and the next share one call.
 */
async function readChainVotes(account: string): Promise<{ votes: Map<string, ViewerVote | null>; complete: boolean } | Refused> {
  "use cache";
  cacheLife(FALLBACK_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.chainVotes", () => readChainVotesNow(account), REFUSED);
}

async function readChainVotesNow(account: string): Promise<{ votes: Map<string, ViewerVote | null>; complete: boolean }> {
  const { history } = await hiveRpc.call(
    "account_history_api.get_account_history",
    { account, start: -1, limit: VOTE_HISTORY_LIMIT, ...VOTE_HISTORY_FILTER },
    voteHistorySchema,
    { timeoutMs: 4_000 },
  );
  const votes = new Map<string, ViewerVote | null>();
  for (const [, { op }] of history) {
    if (op.value.voter !== account) continue;
    const key = voteTargetKey(op.value.author, op.value.permlink);
    if (op.type === "vote_operation") votes.set(key, op.value.weight === 0 ? null : { weight: op.value.weight, rshares: 0 });
    else {
      const vote = votes.get(key);
      if (vote) votes.set(key, { ...vote, rshares: op.value.rshares });
    }
  }
  const oldest = history[0]?.[1].timestamp;
  const complete = history.length < VOTE_HISTORY_LIMIT || (oldest !== undefined && Date.now() - oldest.getTime() > PAYOUT_WINDOW_DAYS * 86_400_000);
  return { votes, complete };
}

async function readFollows(account: string, names: readonly string[]): Promise<Record<string, boolean> | null> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.follows", () => readFollowsNow(account, names), null);
}

async function readFollowsNow(account: string, names: readonly string[]): Promise<Record<string, boolean> | null> {
  const { value: followed, source } = await readWithFallback<Set<string> | null>({
    name: "viewer.follows",
    budget: "viewer",
    // hivemind_app.follows by its unique (follower, following) index; 185 ms for 40 authors.
    primary: async () => {
      const rows = await hafsql.query<{ following_name: string }>(
        `SELECT following_name FROM hafsql.follows WHERE follower_name = $1 AND following_name = ANY($2::text[])`,
        [account, [...names]],
        READ_OPTIONS,
      );
      return new Set(rows.map(({ following_name: name }) => name));
    },
    // The whole follow list from the Hive API; a capped list cannot say "not followed", so the part
    // is unknown then. Imported here: the following DAL imports this module.
    fallback: async () => {
      const graph = await (await import("@/domain/feed/following.data")).readChainFollowGraph(account);
      return graph.degraded ? null : new Set(graph.following);
    },
  });
  shortenOnFallback(source);
  return followed && Object.fromEntries(names.map((name) => [name, followed.has(name)]));
}

async function readCommunities(account: string, names: readonly string[]): Promise<Record<string, boolean> | null> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.communities", () => readCommunitiesNow(account, names), null);
}

async function readCommunitiesNow(account: string, names: readonly string[]): Promise<Record<string, boolean>> {
  const { value: joined, source } = await readWithFallback<Set<string>>({
    name: "viewer.communities",
    budget: "viewer",
    // hive_subscriptions by its unique (account_id, community_id) index; 170 ms.
    primary: async () => {
      const rows = await hafsql.query<{ community_name: string }>(
        `SELECT community_name FROM hafsql.community_subs WHERE account_name = $1 AND community_name = ANY($2::text[])`,
        [account, [...names]],
        READ_OPTIONS,
      );
      return new Set(rows.map(({ community_name: name }) => name));
    },
    // Every subscription, from the Hive API.
    fallback: async () => new Set((await readChainSubscriptions(account, MAX_JOINED_COMMUNITIES)).map(({ community }) => community)),
  });
  shortenOnFallback(source);
  return Object.fromEntries(names.map((name) => [name, joined.has(name)]));
}

/**
 * Which of these posts the account reblogged: hivemind's `hive_reblogs` by its unique (blogger_id,
 * post_id) index, each post resolved by its unique (author, permlink) key. One round trip, bounded
 * by the page. No Hive API fallback: the only listing is the account's whole blog
 * (`bridge.get_account_posts`, 20 a call, unbounded), so when HafSQL cannot answer the part is
 * unknown (null) and the control shows "Reblog" (reblogging again is a no-op for hivemind).
 */
async function readReblogs(account: string, targets: readonly { author: string; permlink: string }[]): Promise<Record<string, boolean> | null> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.reblogs", () => readReblogsNow(account, targets), null);
}

async function readReblogsNow(account: string, targets: readonly { author: string; permlink: string }[]): Promise<Record<string, boolean> | null> {
  const { value: reblogged, source } = await readWithFallback<Set<string> | null>({
    name: "viewer.reblogs",
    budget: "viewer",
    primary: async () => {
      const rows = await hafsql.query<{ author: string; permlink: string }>(
        `SELECT k.author, k.permlink
         FROM unnest($2::text[], $3::text[]) AS k(author, permlink)
         JOIN hivemind_app.hive_accounts ha ON ha.name = k.author
         JOIN hivemind_app.hive_permlink_data pd ON pd.permlink = k.permlink
         JOIN hivemind_app.hive_posts hp ON hp.author_id = ha.id AND hp.permlink_id = pd.id
         JOIN hivemind_app.hive_reblogs r ON r.post_id = hp.id
         WHERE r.blogger_id = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)`,
        [account, targets.map(({ author }) => author), targets.map(({ permlink }) => permlink)],
        READ_OPTIONS,
      );
      return new Set(rows.map((row) => contentKey(row.author, row.permlink)));
    },
    fallback: async () => null,
  });
  shortenOnFallback(source);
  return reblogged && Object.fromEntries(targets.map(({ author, permlink }) => [contentKey(author, permlink), reblogged.has(contentKey(author, permlink))]));
}

/** A part HafSQL could not answer is null; it never fails the others. */
async function orUnknown<T>(part: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    // An expected refusal is summarised by the refusal log; anything else is written here.
    if (expectedRefusal(error) === null) log.info(`${part} unavailable: ${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
}

/** The viewer's unexpired pending actions (votes, follows, joins, reblogs); also read by the Following feed. */
export async function pendingActions(account: string): Promise<PendingActionRecord[]> {
  const rows = await getDb().pendingAction.findMany({
    where: { account, expiresAt: { gt: new Date() } },
    select: { kind: true, target: true, value: true },
  });
  return rows.flatMap((row) => (isPendingKind(row.kind) ? [{ ...row, kind: row.kind }] : []));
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
  const reblogs = request.reblogs ? sorted(request.reblogs, ({ author, permlink }) => contentKey(author, permlink)) : [];
  const muted = request.muted ? [...new Set(request.muted)].sort() : [];
  const [voteRead, followRead, communityRead, saveRead, notInterestedRead, reblogRead, pending, notifications, preferences, mutedRead] = await Promise.all([
    votes.length > 0 ? orUnknown("votes", () => readVotes(account, votes)) : {},
    follows.length > 0 ? orUnknown("follows", () => readFollows(account, follows)) : {},
    communities.length > 0 ? orUnknown("communities", () => readCommunities(account, communities)) : {},
    request.saves?.length ? orUnknown("saves", () => savedStates(account, request.saves ?? [])) : {},
    request.notInterested?.length ? orUnknown("notInterested", () => notInterestedStates(account, request.notInterested ?? [])) : {},
    reblogs.length > 0 ? orUnknown("reblogs", () => readReblogs(account, reblogs)) : {},
    pendingActions(account).catch(() => []),
    // Imported here: the notification DAL reads the follow graph, whose module imports this one.
    request.notifications
      ? orUnknown("notifications", async () => (await import("@/domain/notification/notification.data")).getUnreadNotificationCount(account))
      : null,
    request.preferences ? orUnknown("preferences", () => getContentPreferences(account)) : null,
    muted.length > 0 ? orUnknown("muted", () => readMuted(account, muted)) : null,
  ]);
  return {
    status: "ok",
    state: {
      votes: voteRead && withPendingVotes(voteRead, pending),
      follows: followRead && withPendingFlags(followRead, pending, "follow"),
      communities: communityRead && withPendingFlags(communityRead, pending, "community"),
      ...(request.saves?.length ? { saves: saveRead } : {}),
      ...(request.notInterested?.length ? { notInterested: notInterestedRead } : {}),
      ...(reblogs.length > 0 ? { reblogs: reblogRead && withPendingFlags(reblogRead, pending, "reblog") } : {}),
      ...(request.notifications ? { notifications } : {}),
      ...(request.preferences ? { preferences } : {}),
      ...(muted.length > 0 ? { muted: mutedRead } : {}),
    },
  };
}

/**
 * Which of `names` the account mutes: its own mutes and the mute lists it follows (`mutedAccounts`),
 * from the follow graph the Following feed already caches per account, so no read of its own. A
 * degraded graph whose list mutes could not be read leaves only the own mutes.
 */
async function readMuted(account: string, names: readonly string[]): Promise<Record<string, boolean>> {
  // Imported here: the following DAL imports this module.
  const [{ readFollowGraph }, { mutedAccounts }] = await Promise.all([import("@/domain/feed/following.data"), import("@/domain/feed/following")]);
  const set = mutedAccounts(await readFollowGraph(account));
  return Object.fromEntries(names.map((name) => [name, set.has(name)]));
}

/** The communities the account joined (HafSQL, cached briefly per viewer), newest first; also read by the For-you feed. Throws when HafSQL fails. */
export async function readJoined(account: string): Promise<string[]> {
  return unlessRefused("viewer.joined", await cachedJoined(account));
}

async function cachedJoined(account: string): Promise<string[] | Refused> {
  "use cache";
  cacheLife(VIEWER_CACHE_LIFE);
  cacheTag(viewerTag(account));
  return refusable("viewer.joined", () => readJoinedNow(account), REFUSED);
}

async function readJoinedNow(account: string): Promise<string[]> {
  const { value, source } = await readSubscriptions(account, MAX_JOINED_COMMUNITIES, READ_OPTIONS);
  shortenOnFallback(source);
  return value.map(({ community }) => community);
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

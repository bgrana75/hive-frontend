import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import {
  bulkUpsert,
  commitPage,
  finishRun,
  meteredHafsql,
  pauseBetweenPages,
  readStreamState,
  type BulkWrite,
} from "@/domain/ingest/ingest.data";
import {
  COMMUNITY_SYNC_INTERVAL_HOURS,
  emptyQueryStats,
  type StreamResult,
} from "@/domain/ingest/ingest";
import { bridgePostSchema, BRIDGE_OPTIONS, isUnknownOnChain } from "@/domain/content/bridge.data";
import { communityOf } from "@/domain/content/content";
import { getContentRenderer } from "@/domain/content/content-render";
import { avatarUrl } from "@/domain/media/media";
import { refusable, shortenOnFallback } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { getDb } from "@/server/db";
import { hafsql, readWithFallback, type Sourced } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import {
  communityRules,
  DIRECTORY_PAGE_SIZE,
  isTeamRole,
  MAX_ACCOUNT_COMMUNITIES,
  MAX_PINNED_POSTS,
  MAX_TEAM_MEMBERS,
  POPULAR_COMMUNITIES_LIMIT,
  toCommunityRef,
  type AccountCommunity,
  type CommunityDetail,
  type CommunityDirectoryPage,
  type CommunityExtras,
  type CommunityProfile,
  type CommunitySummary,
} from "./community";

/**
 * The community mirror: hivemind_app.hive_communities copied into our `community` table. There
 * are only a few thousand, so the stream re-reads all of them every COMMUNITY_SYNC_INTERVAL_HOURS,
 * paged by hivemind id. The cursor holds the last id of a sync in progress and is null between
 * syncs, so an interrupted sync resumes where it stopped.
 */

const COMMUNITY_PAGE_SIZE = 1_000;
const HAFSQL_TIMEOUT_MS = 30_000;

interface HafsqlCommunityRow {
  id: number;
  name: string;
  title: string | null;
  about: string | null;
  description: string | null;
  lang: string | null;
  is_nsfw: boolean | null;
  subscribers: number | null;
  num_authors: number | null;
  rank: number | null;
  created_at: Date;
}

export interface CommunityRecord {
  name: string;
  title: string;
  about: string;
  description: string;
  lang: string | null;
  isNsfw: boolean;
  subscribers: number;
  numAuthors: number;
  rank: number;
  createdAt: Date;
}

/** The ONE place a hivemind community row becomes a stored community. */
export function toCommunityRecord(row: HafsqlCommunityRow): CommunityRecord {
  const lang = row.lang?.trim().toLowerCase() ?? "";
  return {
    name: row.name,
    title: row.title?.trim() || row.name,
    about: row.about ?? "",
    description: row.description ?? "",
    lang: lang === "" ? null : lang,
    isNsfw: row.is_nsfw ?? false,
    subscribers: row.subscribers ?? 0,
    numAuthors: row.num_authors ?? 0,
    rank: row.rank ?? 0,
    createdAt: row.created_at,
  };
}

const COMMUNITY_WRITE: BulkWrite = {
  table: "community",
  key: ["name"],
  touch: "synced_at",
  columns: [
    { name: "name", type: "text" },
    { name: "title", type: "text" },
    { name: "about", type: "text" },
    { name: "description", type: "text" },
    { name: "lang", type: "text" },
    { name: "is_nsfw", type: "boolean" },
    { name: "subscribers", type: "integer" },
    { name: "num_authors", type: "integer" },
    { name: "rank", type: "integer" },
    { name: "created_at", type: "timestamptz" },
  ],
};

const toCommunityColumns = (record: CommunityRecord) => ({
  name: record.name,
  title: record.title,
  about: record.about,
  description: record.description,
  lang: record.lang,
  is_nsfw: record.isNsfw,
  subscribers: record.subscribers,
  num_authors: record.numAuthors,
  rank: record.rank,
  created_at: record.createdAt,
});

/** Syncs every community when the last full sync is older than the interval, or one is unfinished. */
export async function syncCommunities(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("communities");

  const due =
    state.completedAt === null ||
    Date.now() - state.completedAt.getTime() >= COMMUNITY_SYNC_INTERVAL_HOURS * 3_600_000;
  if (state.cursor === null && !due) {
    return { stream: "communities", read: 0, written: 0, skipped: "synced recently", hafsql: stats };
  }

  let stored = state.cursor;
  let read = 0;
  let written = 0;
  for (;;) {
    const rows = await query<HafsqlCommunityRow>(
      `SELECT id, name, title, about, description, lang, is_nsfw, subscribers, num_authors, rank,
              created_at
       FROM hivemind_app.hive_communities
       WHERE id > $1 ORDER BY id LIMIT $2`,
      [stored ?? "0", COMMUNITY_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    const last = rows.length < COMMUNITY_PAGE_SIZE;
    // The last page closes the sync: the cursor goes back to null.
    const next = last ? null : String(rows[rows.length - 1].id);
    written += await commitPage("communities", stored, next, (tx) =>
      bulkUpsert(tx, COMMUNITY_WRITE, rows.map(toCommunityRecord).map(toCommunityColumns)),
    );
    stored = next;
    read += rows.length;
    if (last) break;
    await pauseBetweenPages();
  }

  const durationMs = Math.round(performance.now() - started);
  await finishRun("communities", { completed: true, count: written, durationMs });
  return { stream: "communities", read, written, hafsql: stats };
}

// ---------------------------------------------------------------------------------------------
// Reads for the UI.

/** The ONE place a stored community becomes a CommunitySummary. */
export function toCommunitySummary(row: { name: string; title: string; subscribers: number }): CommunitySummary {
  return { ...toCommunityRef(row.name, row.title), subscribers: row.subscribers };
}

/**
 * The most subscribed communities, NSFW ones left out (the public-feed rule). Cached across
 * requests for an hour (`cacheLife("hours")`): the mirror re-syncs communities every 6 hours and
 * subscriber counts move slowly. `connection()` keeps it out of the build-time prerender, so
 * `next build` never needs the database; the cached result is still shared by every request.
 */
export async function getPopularCommunities(): Promise<CommunitySummary[]> {
  await connection();
  return cachedPopularCommunities();
}

async function cachedPopularCommunities(): Promise<CommunitySummary[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const rows = await getDb().community.findMany({
    where: { isNsfw: false },
    orderBy: [{ subscribers: "desc" }, { name: "asc" }],
    take: POPULAR_COMMUNITIES_LIMIT,
    select: { name: true, title: true, subscribers: true },
  });
  return rows.map(toCommunitySummary);
}

/** The ONE place a stored community becomes a CommunityDetail. */
export function toCommunityDetail(row: {
  name: string;
  title: string;
  subscribers: number;
  about: string;
  numAuthors: number;
}): CommunityDetail {
  return { ...toCommunitySummary(row), about: row.about.trim(), activeAuthors: row.numAuthors };
}

const DETAIL_SELECT = { name: true, title: true, subscribers: true, about: true, numAuthors: true } as const;

/**
 * One community from the mirror, or null when it is not mirrored. Cached for an hour like the
 * popular list: communities re-sync every 6 hours. `connection()` keeps it out of the prerender.
 */
export async function getCommunity(name: string): Promise<CommunityDetail | null> {
  await connection();
  return cachedCommunity(name);
}

async function cachedCommunity(name: string): Promise<CommunityDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const row = await getDb().community.findUnique({ where: { name }, select: DETAIL_SELECT });
  return row ? toCommunityDetail(row) : null;
}

// ---------------------------------------------------------------------------------------------
// The community page.

/**
 * What the mirror does not hold, read from hivemind for one community in ONE query by unique
 * indexes (measured 2026-12-23 on hive-167922: 185 ms round trip): the rules (`flag_text`), the
 * team (`community_roles`, role 4 and up) and the keys of its pinned posts (`hive_posts.is_pinned`,
 * partial index). docs/HAFSQL_NOTES.md §3.
 */
interface HafsqlCommunityExtrasRow {
  flag_text: string | null;
  team: { account: string; role: string; title: string | null }[] | null;
  pinned: { author: string; permlink: string }[] | null;
}

/** The ONE place hivemind's extras row becomes CommunityExtras. */
export function toCommunityExtras(row: HafsqlCommunityExtrasRow): CommunityExtras {
  return {
    rules: communityRules(row.flag_text),
    team: (row.team ?? []).flatMap(({ account, role, title }) =>
      isTeamRole(role) ? [{ user: toUserRef(account), role, title: title?.trim() || null }] : [],
    ),
    pinned: row.pinned ?? [],
  };
}

/**
 * Rules, team and pinned posts change rarely and only by a moderator's action: revalidate every
 * 15 minutes, so a busy community page costs the shared HafSQL node at most 4 queries an hour,
 * and drop an idle entry after a day.
 */
const EXTRAS_CACHE_LIFE = { stale: 300, revalidate: 900, expire: 86_400 } as const;
const EXTRAS_TIMEOUT_MS = 5_000;

/**
 * A community's rules, team and pinned post keys from hivemind, or null for an unknown community or
 * when the reads were refused now (the page omits rules and team; no pinned posts). Throws when
 * HafSQL fails.
 */
export async function getCommunityExtras(name: string): Promise<CommunityExtras | null> {
  await connection();
  if (communityOf(name) === null) return null;
  return cachedCommunityExtras(name);
}

async function cachedCommunityExtras(name: string): Promise<CommunityExtras | null> {
  "use cache";
  cacheLife(EXTRAS_CACHE_LIFE);
  cacheTag("communities");
  return refusable("community.extras", () => readCommunityExtras(name), null);
}

async function readCommunityExtras(name: string): Promise<CommunityExtras | null> {
  const { value: row, source } = await readWithFallback<HafsqlCommunityExtrasRow | null>({
    name: "community.extras",
    budget: "lookup",
    primary: async () => {
      const [found] = await hafsql.query<HafsqlCommunityExtrasRow>(
        `SELECT hc.flag_text,
           (SELECT json_agg(json_build_object('account', r.account_name, 'role', r.role, 'title', r.title)
                            ORDER BY r.role_id DESC, r.account_name)
              FROM (SELECT account_name, role, role_id, title FROM hafsql.community_roles
                    WHERE community_name = hc.name AND role_id >= 4
                    ORDER BY role_id DESC, account_name LIMIT $2) r) AS team,
           (SELECT json_agg(json_build_object('author', p.author, 'permlink', p.permlink) ORDER BY p.id DESC)
              FROM (SELECT hp.id, ha.name AS author, pd.permlink
                    FROM hivemind_app.hive_posts hp
                    JOIN hivemind_app.hive_accounts ha ON ha.id = hp.author_id
                    JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
                    WHERE hp.community_id = hc.id AND hp.is_pinned AND hp.counter_deleted = 0 AND hp.depth = 0
                    ORDER BY hp.id DESC LIMIT $3) p) AS pinned
         FROM hivemind_app.hive_communities hc
         WHERE hc.name = $1`,
        [name, MAX_TEAM_MEMBERS, MAX_PINNED_POSTS],
        { timeoutMs: EXTRAS_TIMEOUT_MS, maxAttempts: 2 },
      );
      return found ?? null;
    },
    fallback: () => bridgeCommunityExtrasRow(name),
  });
  shortenOnFallback(source);
  return row ? toCommunityExtras(row) : null;
}

/** Team roles from moderator up, strongest first: the order of hivemind's role ids (8, 6, 4). */
const TEAM_ROLE_ORDER = ["owner", "admin", "mod"];
/** Newest posts read to find the pins: the bridge lists a community's pinned posts first. */
const PIN_SCAN_LIMIT = 20;

const bridgeCommunitySchema = z.object({
  flag_text: z.string().nullable().catch(null),
  team: z.array(z.tuple([z.string(), z.string(), z.string().nullable().catch(null)])).catch([]),
});

/**
 * The extras row from a Hive API node (the fallback): rules and team from `bridge.get_community`,
 * pinned post keys from the first page of `bridge.get_ranked_posts` (sort "created"), where the
 * bridge puts pinned posts first. Null for an unknown community. Same row shape as the HafSQL query.
 */
async function bridgeCommunityExtrasRow(name: string): Promise<HafsqlCommunityExtrasRow | null> {
  let community: z.infer<typeof bridgeCommunitySchema>;
  try {
    community = await hiveRpc.call("bridge.get_community", { name }, bridgeCommunitySchema, BRIDGE_OPTIONS);
  } catch (error) {
    if (isUnknownOnChain(error)) return null;
    throw error;
  }
  const posts = await hiveRpc.call("bridge.get_ranked_posts", { sort: "created", tag: name, limit: PIN_SCAN_LIMIT }, z.array(bridgePostSchema), BRIDGE_OPTIONS);
  const team = community.team
    .filter(([, role]) => TEAM_ROLE_ORDER.includes(role))
    .sort(([a, roleA], [b, roleB]) => TEAM_ROLE_ORDER.indexOf(roleA) - TEAM_ROLE_ORDER.indexOf(roleB) || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_TEAM_MEMBERS)
    .map(([account, role, title]) => ({ account, role, title }));
  const pinned = posts
    .filter((post) => post.stats.is_pinned && post.depth === 0)
    .sort((a, b) => b.created.getTime() - a.created.getTime())
    .slice(0, MAX_PINNED_POSTS)
    .map(({ author, permlink }) => ({ author, permlink }));
  return { flag_text: community.flag_text, team, pinned };
}

const PROFILE_SELECT = { ...DETAIL_SELECT, description: true, lang: true, createdAt: true } as const;

/**
 * The community page's community, from our mirror only (cached like `getCommunity`, with the
 * rendered description), or null when it is not mirrored (unknown, or newer than the last
 * 6-hourly sync). The page's existence check and header: it never waits on HafSQL. The rules,
 * team and pinned posts stream in after it (`getCommunityExtras`).
 */
export async function getCommunityProfile(name: string): Promise<CommunityProfile | null> {
  await connection();
  if (communityOf(name) === null) return null;
  return cachedCommunityProfile(name);
}

async function cachedCommunityProfile(name: string): Promise<CommunityProfile | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const row = await getDb().community.findUnique({ where: { name }, select: PROFILE_SELECT });
  if (!row) return null;
  return toCommunityProfileBase(row, await getContentRenderer("comment"));
}

/**
 * Whether the mirror holds `name`: the same lookup as the community page (which shows a 404 for a
 * community the mirror does not hold), uncached, for the proxy's existence check (src/domain/existence).
 */
export async function isCommunityMirrored(name: string): Promise<boolean> {
  return (await getDb().community.count({ where: { name } })) > 0;
}

/** The ONE place a stored community becomes a CommunityProfile. */
export function toCommunityProfileBase(
  row: Parameters<typeof toCommunityDetail>[0] & { description: string; lang: string | null; createdAt: Date },
  render: (body: string) => string,
): CommunityProfile {
  const description = row.description.trim();
  return {
    ...toCommunityDetail(row),
    // The page header shows it at 64px: the 128px picture, sharp on dense screens.
    avatarUrl: avatarUrl(row.name, "medium"),
    descriptionHtml: description === "" ? "" : render(description),
    lang: row.lang,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------
// The directory and lists of known communities.

/**
 * One page of the communities directory: most active first (authors active recently, as hivemind
 * counts them), then most subscribed; NSFW ones left out (the public-feed rule). `query` (from
 * `directoryQuery`) filters by name or title, case-insensitive. About 4,300 rows: a filtered scan
 * takes milliseconds. Cached an hour per query, page and size, like the popular list. The ONE
 * community search: the directory (`DIRECTORY_PAGE_SIZE`) and the post composer's picker
 * (`COMMUNITY_PICKER_LIMIT`, through `findCommunities`) both read it.
 */
export async function getCommunityDirectory(
  query: string,
  page: number,
  pageSize: number = DIRECTORY_PAGE_SIZE,
): Promise<CommunityDirectoryPage> {
  await connection();
  return cachedCommunityDirectory(query, page, pageSize);
}

async function cachedCommunityDirectory(query: string, page: number, pageSize: number): Promise<CommunityDirectoryPage> {
  "use cache";
  cacheLife("hours");
  cacheTag("communities");
  const rows = await getDb().community.findMany({
    where: {
      isNsfw: false,
      ...(query === ""
        ? {}
        : { OR: [{ name: { contains: query, mode: "insensitive" } }, { title: { contains: query, mode: "insensitive" } }] }),
    },
    orderBy: [{ numAuthors: "desc" }, { subscribers: "desc" }, { name: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
    select: DETAIL_SELECT,
  });
  return {
    communities: rows.slice(0, pageSize).map(toCommunityDetail),
    page,
    hasNext: rows.length > pageSize,
  };
}

/** A subscription as hivemind stores it, with the account's role in that community when it has one. */
export interface Subscription {
  community: string;
  /** hivemind's role name (`owner`, `admin`, `mod`, `member`, `muted` …), or null. */
  role: string | null;
}

/**
 * The communities `account` subscribes to, newest subscription first, at most `limit`:
 * `hafsql.community_subs` by account, the role from `hafsql.community_roles` by its unique key
 * (35 ms on the node for 54 subscriptions, about 0.18 s round trip, 2026-12-23); when HafSQL is
 * unavailable, from a Hive API node. Uncached: the callers cache it (the viewer's lists per viewer,
 * a profile's tab per account) and shorten their cache for a fallback `source`. Throws when both fail.
 */
export async function readSubscriptions(
  account: string,
  limit: number,
  options: { timeoutMs: number; maxAttempts: number },
): Promise<Sourced<Subscription[]>> {
  return readWithFallback<Subscription[]>({
    name: "community.subscriptions",
    budget: "lookup",
    primary: async () => {
      const rows = await hafsql.query<{ community_name: string; role: string | null }>(
        `SELECT s.community_name, r.role FROM hafsql.community_subs s
         LEFT JOIN hafsql.community_roles r ON r.community_name = s.community_name AND r.account_name = s.account_name
         WHERE s.account_name = $1 ORDER BY s.created_at DESC LIMIT $2`,
        [account, limit],
        options,
      );
      return rows.map(({ community_name: community, role }) => ({ community, role }));
    },
    fallback: () => readChainSubscriptions(account, limit),
  });
}

/**
 * The subscriptions from a Hive API node (the fallback; uncached): `bridge.list_all_subscriptions`,
 * every subscription with the account's role, in the bridge's order (not by date).
 */
export async function readChainSubscriptions(account: string, limit: number): Promise<Subscription[]> {
  const rows = await hiveRpc.call("bridge.list_all_subscriptions", { account }, bridgeSubscriptionsSchema, BRIDGE_OPTIONS);
  return rows.slice(0, limit).map(([community, , role]) => ({ community, role: role === "guest" ? null : role }));
}

/** `[community, title, role, label]` rows of `bridge.list_all_subscriptions`. */
const bridgeSubscriptionsSchema = z.array(z.tuple([z.string(), z.string(), z.string(), z.string()]).rest(z.unknown()));

/** A profile's Communities tab revalidates every 10 minutes: subscriptions change rarely. */
const ACCOUNT_COMMUNITIES_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;

/**
 * The communities `account` subscribes to, newest subscription first, as directory rows with the
 * account's team role (owner, admin, moderator) where it has one. Titles and counts from our
 * community mirror; a community it does not hold yet shows by name. Null when the reads were refused
 * now (the tab says it could not be read). Throws when HafSQL fails.
 */
export async function getAccountCommunities(account: string): Promise<AccountCommunity[] | null> {
  await connection();
  return cachedAccountCommunities(account);
}

async function cachedAccountCommunities(account: string): Promise<AccountCommunity[] | null> {
  "use cache";
  cacheLife(ACCOUNT_COMMUNITIES_CACHE_LIFE);
  cacheTag("communities");
  return refusable("community.accountCommunities", () => readAccountCommunities(account), null);
}

async function readAccountCommunities(account: string): Promise<AccountCommunity[]> {
  const { value: subscriptions, source } = await readSubscriptions(account, MAX_ACCOUNT_COMMUNITIES, { timeoutMs: 5_000, maxAttempts: 2 });
  shortenOnFallback(source);
  if (subscriptions.length === 0) return [];
  const rows = await getDb().community.findMany({
    where: { name: { in: subscriptions.map(({ community }) => community) } },
    select: DETAIL_SELECT,
  });
  const byName = new Map(rows.map((row) => [row.name, toCommunityDetail(row)]));
  return subscriptions.map(({ community, role }) => ({
    ...(byName.get(community) ?? { ...toCommunityRef(community, null), subscribers: 0, about: "", activeAuthors: 0 }),
    role: isTeamRole(role) ? role : null,
  }));
}

/**
 * The communities among `names` the mirror knows, as list entries, by title. Uncached: for a
 * per-viewer list (the communities they joined); one lookup by primary key.
 */
export async function getCommunitySummaries(names: readonly string[]): Promise<CommunitySummary[]> {
  if (names.length === 0) return [];
  const rows = await getDb().community.findMany({
    where: { name: { in: [...names] } },
    orderBy: [{ title: "asc" }, { name: "asc" }],
    select: { name: true, title: true, subscribers: true },
  });
  return rows.map(toCommunitySummary);
}

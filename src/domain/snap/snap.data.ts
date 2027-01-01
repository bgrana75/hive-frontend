import "server-only";

import { cacheLife, cacheTag, updateTag } from "next/cache";
import { connection } from "next/server";

import { routes } from "@/config/routes";
import { SNAP_COMPOSE_CONTAINER } from "@/config/snaps";
import {
  afterId,
  archivePage,
  contentKey,
  decodeArchiveCursor,
  displayedEditTime,
  encodeArchiveCursor,
  excerptOf,
  leadStillOf,
  payoutDisplay,
  PUBLIC_FEED_MODERATION_MASK,
  SNAP_CONTAINERS,
  visibilityOf,
  type ArchiveCursor,
} from "@/domain/content/content";
import { readBridgeAccountPosts, readBridgePost } from "@/domain/content/bridge.data";
import { authorChainPage, chainContentByKey, type ChainContent } from "@/domain/content/content.data";
import { getContentRenderer, type BodyRender } from "@/domain/content/content-render";
import { isAccountName, isPermlink } from "@/domain/content/hive-identifiers";
import { likeCounts } from "@/domain/like/like.data";
import { toCommunityRef } from "@/domain/community/community";
import { refusable, type Refused, REFUSED, shortenOnFallback, unlessRefused } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hafsql, readWithFallback } from "@/server/hafsql";

import {
  AUTO_THREADS,
  decodeSnapCursor,
  displayedSnapBody,
  encodeSnapCursor,
  isSnapContainer,
  NO_SNAP_FILTER,
  SNAP_PAGE_SIZE,
  snapSourceOf,
  type SnapCommunity,
  type SnapComposeTarget,
  type SnapCursor,
  type SnapDetail,
  type SnapFilter,
  type SnapPage,
  type SnapSummary,
  type SnapTimelinePage,
} from "./snap";

/**
 * The snaps DAL. The timeline reads our mirror (`content`, kind SNAP, written by the light ingest
 * pass every 30 s: docs/INGEST.md), never HafSQL at request time (CLAUDE.md §6). A snap's own page
 * reads the mirror first and HafSQL by key when the mirror does not hold it, as post pages do.
 *
 * Caching (CLAUDE.md §4), the same reasoning as the Posts New feed (post.data.ts):
 * - timeline pages: revalidate 15 s, expire 4 min, stale 30 s (`TIMELINE_CACHE_LIFE`);
 * - snap pages: revalidate 2 min, expire 1 h, stale 1 min (`SNAP_PAGE_CACHE_LIFE`);
 * - the compose target (the container's newest post): revalidate 5 min, expire 1 h. Containers
 *   open a new post every few hours to days; a snap into the previous one still shows there.
 * The public functions call `connection()` first, so nothing here runs while prerendering.
 */

const TIMELINE_CACHE_LIFE = { stale: 30, revalidate: 15, expire: 240 } as const;
const SNAP_PAGE_CACHE_LIFE = { stale: 60, revalidate: 120, expire: 3_600 } as const;
const COMPOSE_TARGET_CACHE_LIFE = { stale: 60, revalidate: 300, expire: 3_600 } as const;
/** Tag for on-demand invalidation of every snaps read. */
export const SNAPS_CACHE_TAG = "snaps";
/** Tag of one snap's page. */
export const snapCacheTag = (author: string, permlink: string) => `snap:${author}/${permlink}`;

/** Expires one snap's page and the snap timelines at once (its author deleted it). Server Actions only (updateTag). */
export function invalidateSnap(author: string, permlink: string): void {
  updateTag(snapCacheTag(author, permlink));
  updateTag(SNAPS_CACHE_TAG);
}

/** A request waits at most this long on the shared HafSQL node. */
const LOOKUP_TIMEOUT_MS = 5_000;
/** How far up a reply's ancestors are followed to find its snap (a guard; real threads are shallow). */
const WALK_MAX_LEVELS = 50;
/** How far back the compose target looks for the container's newest post. */
const CONTAINER_POST_MAX_AGE_DAYS = 14;

/**
 * The ONE rule for which snaps anyone but their author may see in a list (a profile's Snaps tab,
 * and the base of the timeline's rule): snaps, not deleted, not tagged nsfw, nothing a Hive
 * front-end would hide or grey (the public Posts feed's MODERATION mask). Its pure form, for snaps
 * read from the chain, is `isHiddenSnap`.
 */
const IS_VISIBLE_SNAP = Prisma.sql`c.kind = 'SNAP'
  AND NOT c.deleted
  AND NOT ('nsfw' = ANY(c.tags))
  AND (c.moderation IS NULL OR c.moderation & ${PUBLIC_FEED_MODERATION_MASK}::int = 0)`;

/** What the author sees of their own snaps on their profile: every snap that is not deleted. */
const IS_OWN_SNAP = Prisma.sql`c.kind = 'SNAP' AND NOT c.deleted`;

/**
 * The ONE rule for which snaps the public timeline shows, over `content c`: snaps, not deleted,
 * not tagged nsfw, nothing a Hive front-end would hide or grey (the same MODERATION mask as the
 * public Posts feed), not written by an automated account (`automated_account`: the timeline is
 * chronological, so there is no ranking penalty to demote them, as Hot does for posts), and not
 * in an auto-generated thread (AUTO_THREADS). A snap not checked for moderation yet (null; the
 * light pass checks it within seconds) is shown.
 */
export const IS_PUBLIC_SNAP = publicSnapRule(true);

/**
 * IS_PUBLIC_SNAP with or without its automated-account part: `hideAutomated` false keeps the snaps of
 * automated accounts, for a viewer who turned "Hide automated comments and snaps" off (Settings →
 * Content). Every other part, auto threads included, is the same.
 */
export function publicSnapRule(hideAutomated: boolean): Prisma.Sql {
  return Prisma.sql`${IS_VISIBLE_SNAP}
  ${hideAutomated ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM automated_account a WHERE a.account = c.author)` : Prisma.empty}
  AND NOT EXISTS (
    SELECT 1 FROM unnest(${AUTO_THREADS.map(({ container }) => container)}::text[],
                         ${AUTO_THREADS.map(({ permlinkPrefix }) => permlinkPrefix)}::text[]) AS t(container, prefix)
    WHERE c.parent_author = t.container AND starts_with(c.parent_permlink, t.prefix))`;
}

/** A timeline row. */
interface SnapRow {
  id: number;
  author: string;
  permlink: string;
  parent_author: string;
  body: string;
  /** The stored first image (`content.images[1]`): the still of a video the snap leads with (`leadStillOf`). */
  image: string | null;
  created_at: Date;
  reply_count: number;
  like_count: number | bigint;
  pending_payout_hbd: bigint;
  payout_hbd: bigint;
}

const SNAP_COLUMNS = Prisma.sql`c.id, c.author, c.permlink, c.parent_author, c.body, c.images[1] AS image, c.created_at, c.reply_count,
  COALESCE(l.count, 0) AS like_count, c.pending_payout_hbd, c.payout_hbd`;
const LIKE_COUNT_JOIN = Prisma.sql`LEFT JOIN like_count l ON l.author = c.author AND l.permlink = c.permlink`;

/**
 * The ONE place a snap row becomes a SnapSummary. Add a field or rule here and nowhere else.
 * `render` is the content renderer; `asOf` is when the page was computed (payout state).
 */
export function toSnapSummary(row: SnapRow, asOf: Date, render: BodyRender): SnapSummary {
  return {
    id: row.id,
    author: toUserRef(row.author),
    permlink: row.permlink,
    url: routes.snap(row.author, row.permlink),
    source: snapSourceOf(row.parent_author),
    createdAt: row.created_at.toISOString(),
    bodyHtml: render(displayedSnapBody(row.body), { leadStill: leadStillOf(row.body, row.image) }),
    replyCount: row.reply_count,
    likeCount: Number(row.like_count),
    payout: payoutDisplay(
      { createdAt: row.created_at, pendingPayoutHbd: row.pending_payout_hbd, payoutHbd: row.payout_hbd },
      asOf,
    ),
  };
}

/** A snap page's row: a timeline row plus what only the page needs. */
interface SnapDetailRow extends SnapRow {
  tags: string[];
  edited_at: Date | null;
  moderation: number | null;
  deleted: boolean;
}

/** The ONE place a snap row becomes a SnapDetail: `toSnapSummary` plus the page's fields. */
export function toSnapDetail(row: SnapDetailRow, asOf: Date, render: BodyRender): SnapDetail {
  return {
    ...toSnapSummary(row, asOf, render),
    visibility: visibilityOf(row.moderation, row.tags.includes("nsfw")),
    editedAt: displayedEditTime(row.created_at, row.edited_at),
    excerpt: excerptOf(displayedSnapBody(row.body)),
    asOf: asOf.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------
// The timeline

/**
 * One page of the public snaps timeline, newest first, after `cursor` (null for the first page),
 * narrowed by `filter` (one container and/or one community; `NO_SNAP_FILTER` for everything).
 * `hideAutomated` false (a viewer's setting) keeps automated accounts' snaps: a second public
 * variant of the same cache, keyed by that one boolean, never by who asks.
 */
export async function getSnapTimeline(cursor: string | null, filter: SnapFilter = NO_SNAP_FILTER, hideAutomated = true): Promise<SnapTimelinePage> {
  await connection();
  return cachedTimeline(decodeSnapCursor(cursor), filter.container, filter.community, hideAutomated);
}

/**
 * The ONE place a timeline filter becomes SQL, over `content c`. The container is `parent_author`
 * (the (kind, created_at) index, then a filter: every container is a large share of snaps); the
 * community is `snap_community` (its own (snap_community, created_at) index).
 */
function snapFilterSql(container: string | null, community: string | null): Prisma.Sql {
  return Prisma.sql`${container ? Prisma.sql`AND c.parent_author = ${container}` : Prisma.empty}
    ${community ? Prisma.sql`AND c.snap_community = ${community}` : Prisma.empty}`;
}

async function cachedTimeline(
  cursor: SnapCursor | null,
  container: string | null,
  community: string | null,
  hideAutomated: boolean,
): Promise<SnapTimelinePage> {
  "use cache";
  cacheLife(TIMELINE_CACHE_LIFE);
  cacheTag(SNAPS_CACHE_TAG);
  const asOf = new Date();
  const after = cursor ? Prisma.sql`AND (c.created_at, c.id) < (${new Date(cursor.createdAt)}, ${cursor.id})` : Prisma.empty;
  const [rows, render] = await Promise.all([
    getDb().$queryRaw<SnapRow[]>`
      SELECT ${SNAP_COLUMNS}
      FROM content c ${LIKE_COUNT_JOIN}
      WHERE ${publicSnapRule(hideAutomated)} ${snapFilterSql(container, community)} ${after}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ${SNAP_PAGE_SIZE + 1}`,
    getContentRenderer("snap"),
  ]);
  const page = rows.slice(0, SNAP_PAGE_SIZE);
  const last = page.at(-1);
  return {
    snaps: page.map((row) => toSnapSummary(row, asOf, render)),
    nextCursor:
      rows.length > SNAP_PAGE_SIZE && last ? encodeSnapCursor({ createdAt: last.created_at.toISOString(), id: last.id }) : null,
    asOf: asOf.toISOString(),
  };
}

/** Communities the filter suggests at most (before the viewer types a name). */
const SNAP_COMMUNITIES_LIMIT = 12;
const SNAP_COMMUNITIES_CACHE_LIFE = { stale: 300, revalidate: 600, expire: 3_600 } as const;

/**
 * Communities that public snaps in the mirror name, most snaps first: the community filter's
 * suggestions, so the list leads with communities that have something to show. One aggregate
 * over the (snap_community, created_at) index, cached 10 minutes.
 */
export async function getSnapCommunities(): Promise<SnapCommunity[]> {
  await connection();
  return cachedSnapCommunities();
}

async function cachedSnapCommunities(): Promise<SnapCommunity[]> {
  "use cache";
  cacheLife(SNAP_COMMUNITIES_CACHE_LIFE);
  cacheTag(SNAPS_CACHE_TAG);
  const rows = await getDb().$queryRaw<{ name: string; title: string | null; snaps: number }[]>`
    SELECT c.snap_community AS name, m.title, count(*)::int AS snaps
    FROM content c LEFT JOIN community m ON m.name = c.snap_community
    WHERE c.snap_community <> '' AND ${IS_PUBLIC_SNAP} AND (m.is_nsfw IS NULL OR NOT m.is_nsfw)
    GROUP BY c.snap_community, m.title
    ORDER BY snaps DESC, c.snap_community
    LIMIT ${SNAP_COMMUNITIES_LIMIT}`;
  return rows.map(({ name, title, snaps }) => ({ community: toCommunityRef(name, title), snaps }));
}

// ---------------------------------------------------------------------------------------------
// An author's snaps (their profile)

/** As an author's posts (post.data.ts): recent pages like the timeline, pages past the mirror longer. */
const AUTHOR_RECENT_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 600 } as const;
const AUTHOR_ARCHIVE_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;

/**
 * Snaps by key from the mirror, as cards keyed with `contentKey` (a missing key is not a mirrored
 * snap, or not visible: IS_VISIBLE_SNAP, unless `viewer` wrote it). For lists of known keys (an
 * account's likes).
 */
export async function mirroredSnapSummaries(
  keys: readonly { author: string; permlink: string }[],
  asOf: Date,
  viewer: string | null = null,
): Promise<Map<string, SnapSummary>> {
  if (keys.length === 0) return new Map();
  const [rows, render] = await Promise.all([
    getDb().$queryRaw<(SnapRow & { visible: boolean })[]>`
      SELECT ${SNAP_COLUMNS}, (${IS_VISIBLE_SNAP}) AS visible
      FROM unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      JOIN content c ON c.author = k.author AND c.permlink = k.permlink ${LIKE_COUNT_JOIN}
      WHERE ${IS_OWN_SNAP}`,
    getContentRenderer("snap"),
  ]);
  return new Map(
    rows
      .filter((row) => row.visible || row.author === viewer)
      .map((row) => [contentKey(row.author, row.permlink), toSnapSummary(row, asOf, render)]),
  );
}

/** Snaps read from the chain, as cards keyed with `contentKey`; hidden ones left out unless `viewer` wrote them. */
export async function chainSnapSummaries(
  chains: readonly ChainContent[],
  asOf: Date,
  viewer: string | null = null,
): Promise<Map<string, SnapSummary>> {
  const snaps = chains.filter((chain) => chain.record?.kind === "SNAP" && !chain.deleted);
  if (snaps.length === 0) return new Map();
  const [rows, render] = await Promise.all([chainSnapRows(snaps), getContentRenderer("snap")]);
  return new Map(
    rows
      .filter((row) => row.author === viewer || !isHiddenSnap(row))
      .map((row) => [contentKey(row.author, row.permlink), toSnapSummary(row, asOf, render)]),
  );
}

/** The pure form of IS_VISIBLE_SNAP, for a snap read from the chain. */
const isHiddenSnap = (row: SnapDetailRow) => row.deleted || visibilityOf(row.moderation, row.tags.includes("nsfw")).hidden;

/**
 * One page of `account`'s snaps in every container, newest first, after `cursor` (`ArchiveCursor`;
 * null for the first page): the mirror for the recent pages, then HafSQL by author (`archivePage`),
 * both mapped by `toSnapSummary`. Others see the snaps IS_VISIBLE_SNAP allows (the timeline's own
 * leaving-out of automated accounts and auto threads does not apply on a profile); with `own`
 * every snap that is not deleted. When a page needs HafSQL and it cannot answer, the page has what
 * the mirror gave and `degraded`, and its cursor tries the chain again.
 */
export async function getAuthorSnaps(account: string, cursor: string | null, own = false): Promise<SnapTimelinePage> {
  await connection();
  if (!isAccountName(account)) return { snaps: [], nextCursor: null, asOf: new Date().toISOString() };
  return cachedAuthorSnaps(account, decodeArchiveCursor(cursor), own);
}

async function cachedAuthorSnaps(account: string, cursor: ArchiveCursor | null, own: boolean): Promise<SnapTimelinePage> {
  "use cache";
  cacheLife(cursor?.phase === "chain" ? AUTHOR_ARCHIVE_CACHE_LIFE : AUTHOR_RECENT_CACHE_LIFE);
  cacheTag(SNAPS_CACHE_TAG);
  const asOf = new Date();
  const visible = own ? IS_OWN_SNAP : IS_VISIBLE_SNAP;
  const [render, page] = await Promise.all([
    getContentRenderer("snap"),
    archivePage<SnapRow, SnapDetailRow>(cursor, SNAP_PAGE_SIZE, {
      mirror: (after, limit) => getDb().$queryRaw<SnapRow[]>`
        SELECT ${SNAP_COLUMNS}
        FROM content c ${LIKE_COUNT_JOIN}
        WHERE ${visible} AND c.author = ${account}
          ${after ? Prisma.sql`AND (c.created_at, c.id) < (${after.createdAt}, ${after.id})` : Prisma.empty}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ${limit}`,
      chain: async (after, limit) => {
        const chain = await authorChainPage(account, "snap", after, limit);
        if (chain === null) return null;
        const { items, nextBeforeId } = chain;
        shortenOnFallback(...items.map(({ content }) => content.source));
        const rows = await chainSnapRows(items.map(({ content }) => content));
        return { items: own ? rows : rows.filter((row) => !isHiddenSnap(row)), next: afterId(nextBeforeId) };
      },
    }),
  ]);
  // A page whose chain part could not be read is kept only briefly, then read again.
  if (page.chainUnavailable) shortenOnFallback("fallback");
  return {
    snaps: [...page.mirror, ...page.chain].map((row) => toSnapSummary(row, asOf, render)),
    nextCursor: page.nextCursor && encodeArchiveCursor(page.nextCursor),
    asOf: asOf.toISOString(),
    ...(page.chainUnavailable ? { degraded: true as const } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// A snap's page

/**
 * What a snap's permalink (`/@author/permlink`) shows, or null when it is not a snap or a reply in
 * a snap's thread (or does not exist, or was deleted): the snap, with the reply in focus for a
 * reply's URL. Throws when the mirror misses and HafSQL fails.
 */
export async function getSnapPage(author: string, permlink: string): Promise<SnapPage | null> {
  await connection();
  if (!isAccountName(author) || !isPermlink(permlink)) return null;
  return unlessRefused("snap.page", await cachedSnapPage(author, permlink));
}

async function cachedSnapPage(author: string, permlink: string): Promise<SnapPage | null | Refused> {
  "use cache";
  cacheLife(SNAP_PAGE_CACHE_LIFE);
  cacheTag(SNAPS_CACHE_TAG, snapCacheTag(author, permlink));
  return refusable("snap.page", () => readSnapPage(author, permlink), REFUSED);
}

async function readSnapPage(author: string, permlink: string): Promise<SnapPage | null> {
  const asOf = new Date();
  const render = await getContentRenderer("snap");
  const mirrored = await mirroredSnapRow(author, permlink);
  if (mirrored) return mirrored.deleted ? null : { snap: toSnapDetail(mirrored, asOf, render), focus: null };

  const chain = await chainContentByKey(author, permlink);
  shortenOnFallback(chain?.source);
  if (!chain || chain.deleted) return null;
  if (isSnapContainer(chain.parentAuthor)) {
    return { snap: toSnapDetail(await chainSnapRow(chain), asOf, render), focus: null };
  }
  // A reply somewhere in a snap's thread (its root is a container): the page is that snap, focused on the reply.
  if (!isSnapContainer(chain.rootAuthor)) return null;
  const snapKey = await snapAncestor(author, permlink);
  if (!snapKey) return null;
  const snapRow = (await mirroredSnapRow(snapKey.author, snapKey.permlink)) ?? (await chainSnapRowByKey(snapKey.author, snapKey.permlink));
  if (!snapRow || snapRow.deleted) return null;
  return { snap: toSnapDetail(snapRow, asOf, render), focus: { author, permlink } };
}

const DETAIL_COLUMNS = Prisma.sql`${SNAP_COLUMNS}, c.tags, c.edited_at, c.moderation, c.deleted`;

/** A snap from the mirror (deleted ones too, so the caller can say "gone"), by its unique key. */
async function mirroredSnapRow(author: string, permlink: string): Promise<SnapDetailRow | null> {
  const [row] = await getDb().$queryRaw<SnapDetailRow[]>`
    SELECT ${DETAIL_COLUMNS}
    FROM content c ${LIKE_COUNT_JOIN}
    WHERE c.kind = 'SNAP' AND c.author = ${author} AND c.permlink = ${permlink}`;
  return row ?? null;
}

/** A snap read from HafSQL as the row the mirror would give (`chainSnapRows` for one). */
async function chainSnapRow(chain: ChainContent): Promise<SnapDetailRow> {
  const [row] = await chainSnapRows([chain]);
  return row;
}

/**
 * Snaps read from HafSQL as the rows the mirror would give, with their likes from our likes index
 * in one query. Their reply count is hivemind's (every depth; the mirror keeps direct replies only,
 * a small difference for a snap outside the mirror).
 */
async function chainSnapRows(chains: readonly ChainContent[]): Promise<SnapDetailRow[]> {
  if (chains.length === 0) return [];
  const likes = await likeCounts(chains);
  return chains.map((chain) => toChainSnapRow(chain, likes));
}

function toChainSnapRow(chain: ChainContent, likes: ReadonlyMap<string, number>): SnapDetailRow {
  const record = chain.record;
  return {
    id: record?.sourceId ?? 0,
    author: chain.author,
    permlink: chain.permlink,
    parent_author: chain.parentAuthor,
    body: record?.body ?? "",
    image: record?.images[0] ?? null,
    created_at: record?.createdAt ?? new Date(0),
    reply_count: chain.replyCount,
    like_count: likes.get(contentKey(chain.author, chain.permlink)) ?? 0,
    pending_payout_hbd: record?.pendingPayoutHbd ?? BigInt(0),
    payout_hbd: record?.payoutHbd ?? BigInt(0),
    tags: record?.tags ?? [],
    edited_at: record?.editedAt ?? null,
    moderation: chain.moderation,
    deleted: chain.deleted,
  };
}

async function chainSnapRowByKey(author: string, permlink: string): Promise<SnapDetailRow | null> {
  const chain = await chainContentByKey(author, permlink);
  shortenOnFallback(chain?.source);
  return chain && chain.record?.kind === "SNAP" ? chainSnapRow(chain) : null;
}

/** Levels the Hive API fallback walks up from a reply to its snap, one bridge.get_post each. */
const FALLBACK_WALK_MAX_LEVELS = 8;

/**
 * The snap a reply belongs to: its ancestor whose parent is a container. A recursive walk up the
 * unique (author, permlink) index of comments_table, one row per level. When HafSQL is down, or
 * does not have a reply published a moment ago, the walk goes up through the Hive API instead
 * (at most FALLBACK_WALK_MAX_LEVELS calls).
 */
async function snapAncestor(author: string, permlink: string): Promise<{ author: string; permlink: string } | null> {
  const { value, source } = await readWithFallback<{ author: string; permlink: string } | null>({
    name: "snap.ancestor",
    budget: "lookup",
    primary: async () => {
      const [row] = await hafsql.query<{ author: string; permlink: string }>(
        `WITH RECURSIVE up AS (
           SELECT c.author, c.permlink, c.parent_author, c.parent_permlink, 0 AS level
           FROM hafsql.comments_table c WHERE c.author = $1 AND c.permlink = $2
           UNION ALL
           SELECT c.author, c.permlink, c.parent_author, c.parent_permlink, up.level + 1
           FROM up JOIN hafsql.comments_table c ON c.author = up.parent_author AND c.permlink = up.parent_permlink
           WHERE up.parent_author <> ALL($3::text[]) AND up.parent_author <> '' AND up.level < $4
         )
         SELECT author, permlink FROM up WHERE parent_author = ANY($3::text[]) LIMIT 1`,
        [author, permlink, SNAP_CONTAINERS, WALK_MAX_LEVELS],
        { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 2 },
      );
      return row ?? null;
    },
    fallback: async () => {
      let key = { author, permlink };
      for (let level = 0; level < FALLBACK_WALK_MAX_LEVELS; level++) {
        const post = await readBridgePost(key.author, key.permlink);
        const parent = post?.parent_author ?? "";
        if (!post || parent === "") return null;
        if (isSnapContainer(parent)) return { author: post.author, permlink: post.permlink };
        key = { author: parent, permlink: post.parent_permlink ?? "" };
      }
      return null;
    },
    isMiss: (found) => found === null,
  });
  shortenOnFallback(source);
  return value;
}

// ---------------------------------------------------------------------------------------------
// Writing

/**
 * Where a new snap goes: SNAP_COMPOSE_CONTAINER's newest post, from HafSQL (one indexed lookup on
 * the container's own posts), else the container post our newest mirrored snap replied to. Null
 * when neither is known; the composer then says it cannot post right now.
 */
export async function getSnapComposeTarget(): Promise<SnapComposeTarget | null> {
  await connection();
  return cachedComposeTarget(SNAP_COMPOSE_CONTAINER);
}

async function cachedComposeTarget(container: string): Promise<SnapComposeTarget | null> {
  "use cache";
  cacheLife(COMPOSE_TARGET_CACHE_LIFE);
  cacheTag(SNAPS_CACHE_TAG);
  const permlink = (await newestContainerPost(container).catch(() => null)) ?? (await newestMirroredContainerPost(container));
  return permlink ? { container, permlink, source: snapSourceOf(container) } : null;
}

async function newestContainerPost(container: string): Promise<string | null> {
  const { value, source } = await readWithFallback<string | null>({
    name: "snap.composeTarget",
    budget: "lookup",
    primary: async () => {
      const [row] = await hafsql.query<{ permlink: string }>(
        `SELECT c.permlink FROM hafsql.comments_table c
         WHERE c.author = $1 AND c.parent_author = '' AND NOT c.deleted
           AND c.created > now() - make_interval(days => $2)
         ORDER BY c.created DESC LIMIT 1`,
        [container, CONTAINER_POST_MAX_AGE_DAYS],
        { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 1 },
      );
      return row?.permlink ?? null;
    },
    fallback: async () => {
      const [post] = await readBridgeAccountPosts(container, "posts", 1);
      return post && Date.now() - post.created.getTime() < CONTAINER_POST_MAX_AGE_DAYS * 86_400_000 ? post.permlink : null;
    },
  });
  shortenOnFallback(source);
  return value;
}

async function newestMirroredContainerPost(container: string): Promise<string | null> {
  const row = await getDb().content.findFirst({
    where: { kind: "SNAP", parentAuthor: container },
    orderBy: { createdAt: "desc" },
    select: { parentPermlink: true },
  });
  return row?.parentPermlink ?? null;
}

// ---------------------------------------------------------------------------------------------
// Lists ranked elsewhere

/**
 * The timeline cards of the public snaps among `ids` (mirror row ids), in the order given; a snap
 * no longer public (deleted, pruned, muted) is left out. For search results (src/domain/search).
 */
export async function snapSummariesByIds(ids: readonly number[], asOf: Date): Promise<SnapSummary[]> {
  if (ids.length === 0) return [];
  const [rows, render] = await Promise.all([
    getDb().$queryRaw<SnapRow[]>`
      SELECT ${SNAP_COLUMNS}
      FROM content c ${LIKE_COUNT_JOIN}
      WHERE ${IS_PUBLIC_SNAP} AND c.id IN (${Prisma.join(ids)})`,
    getContentRenderer("snap"),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toSnapSummary(row, asOf, render)] : [];
  });
}

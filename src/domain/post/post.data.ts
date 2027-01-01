import "server-only";

import { cacheLife, cacheTag, revalidateTag, updateTag } from "next/cache";
import { connection } from "next/server";

import { routes } from "@/config/routes";
import { toCommunityRef } from "@/domain/community/community";
import type { CrossPostHeader } from "@/domain/cross-post/cross-post";
import { getCommunityExtras } from "@/domain/community/community.data";
import {
  afterId,
  archivePage,
  contentKey,
  decodeArchiveCursor,
  displayedEditTime,
  encodeArchiveCursor,
  excerptOf,
  leadStillOf,
  payoutDaysLeft,
  payoutDisplay,
  PUBLIC_FEED_MODERATION_MASK,
  SNAP_CONTAINERS,
  visibilityOf,
  type ArchiveCursor,
} from "@/domain/content/content";
import {
  authorChainPage,
  chainContentByKey,
  chainContentByKeys,
  scopeChainPage,
  type ChainContent,
  type ContentRecord,
} from "@/domain/content/content.data";
import { getContentRenderer, type BodyRender } from "@/domain/content/content-render";
import { threeSpeakUrlPattern } from "@/domain/content/embed";
import { isAccountName, isPermlink } from "@/domain/content/hive-identifiers";
import {
  capPage,
  explainHot,
  rankHot,
  START_CAP_CURSOR,
  type CapCursor,
  type HotBreakdown,
} from "@/domain/feed/feed";
import {
  DISCOVERY_COLUMNS,
  DISCOVERY_JOINS,
  HOT_INPUT_COLUMNS,
  toDiscoveryFacts,
  toHotCandidate,
  type DiscoveryRow,
  type HotCandidate,
  type HotInputRow,
} from "@/domain/feed/hot-inputs.data";
import { likeCounts } from "@/domain/like/like.data";
import { proxiedImageUrl } from "@/domain/media/media";
import { rebloggedByOf } from "@/domain/reblog/reblog";
import { ON_AUTHORS_BLOG, REBLOG_COUNT_COLUMN, reblogCounts, reblogEntries } from "@/domain/reblog/reblog.data";
import { refusable, type Refused, REFUSED, shortenOnFallback, unlessRefused } from "@/domain/source/source.data";
import { AUTHOR_REPUTATION_COLUMN, storedReputations } from "@/domain/user/author-reputation.data";
import { reputationScore, toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import {
  ALL_POSTS,
  capsCommunities,
  continuesOnChain,
  decodeCursor,
  encodeCursor,
  HOT_WINDOW_DAYS,
  mobileMediaOf,
  POST_PAGE_SIZE,
  postLayoutOf,
  type ArchiveScope,
  type FeedCursor,
  type PostDetail,
  type PostFeedPage,
  type PostPage,
  type PostScope,
  type PostSort,
  type PostSummary,
} from "./post";
import { cardGalleryOf } from "./post-gallery";
import { postVideoOf } from "./post-video";
import { toTopicRef } from "./topic";

/**
 * The posts DAL: feeds read from our mirror (`content`, kind POST), never from HafSQL at request
 * time (CLAUDE.md §6).
 *
 * Caching (CLAUDE.md §4): the logged-out feed is public and the same for everyone, so pages are
 * cached across requests with `'use cache'`. The light ingest pass writes new posts every 30 s
 * (docs/INGEST.md §1), so the lifetimes are short enough not to waste that, and long enough that
 * the database sees a bounded number of feed queries however busy the site:
 * - New, revalidate 15 s (`NEW_FEED_CACHE_LIFE`): a new post is in the mirror at most ~30 s after
 *   its block, and in New at most 15 s later (plus the one request that triggers the background
 *   refresh). Cost: at most 4 queries a minute per cached page, i.e. per cursor in use.
 * - Hot, revalidate 30 s (`HOT_FEED_CACHE_LIFE`), for the candidate snapshot and its pages: the
 *   snapshot is the heavier query (every candidate's ranking inputs) and ranks move slowly; a new
 *   post (score near 1, the top third) appears within 30 s of reaching the mirror.
 * - expire 4 min for both: under 5 minutes, so Next.js keeps the feed out of the build-time
 *   prerender (a "dynamic hole", cacheLife docs "Prerendering behavior"): `next build` never needs
 *   the database, and an idle server never serves a feed older than 4 minutes.
 * - stale 30 s: the client router's minimum.
 * The public functions also call `connection()` first, so nothing here runs while prerendering
 * even if the lifetime is changed later.
 */

const NEW_FEED_CACHE_LIFE = { stale: 30, revalidate: 15, expire: 240 } as const;
const HOT_FEED_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 240 } as const;
/** Tag for on-demand invalidation of every posts feed (e.g. after our own post is published). */
export const POSTS_CACHE_TAG = "posts";

/** `c` = the post, `m` = its community (needed by IS_PUBLIC_POST). */
export const POSTS_WITH_COMMUNITY = Prisma.sql`content c LEFT JOIN community m ON m.name = c.community`;

/**
 * The ONE rule for which posts a logged-out, public feed may show: root posts, not deleted, not
 * tagged nsfw, not in a community flagged NSFW, and nothing a Hive front-end would hide or grey
 * (`content.moderation`, MODERATION in src/domain/content/content.ts: community mutes, low
 * reputation, muted role, hidden, shared mute lists). A post not checked yet (null; the light pass
 * checks new posts within seconds) is shown. Every feed query has it in its WHERE clause, over
 * POSTS_WITH_COMMUNITY.
 */
export const IS_PUBLIC_POST = Prisma.sql`c.kind = 'POST'
  AND NOT c.deleted
  AND NOT ('nsfw' = ANY(c.tags))
  AND m.is_nsfw IS NOT TRUE
  AND (c.moderation IS NULL OR c.moderation & ${PUBLIC_FEED_MODERATION_MASK}::int = 0)`;

/**
 * What the author sees of their own posts on their profile: every root post that is not deleted,
 * whatever would hide it from others (the post page shows them its notice). Same shape as
 * IS_PUBLIC_POST, over POSTS_WITH_COMMUNITY.
 */
const IS_OWN_POST = Prisma.sql`c.kind = 'POST' AND NOT c.deleted`;

/**
 * The ONE place a feed scope becomes SQL, ANDed after IS_PUBLIC_POST. A community uses the
 * `(community, created_at)` index; a topic the GIN index on `tags` (`@>`, not `= ANY`, which no
 * index serves); an author the `(author, created_at)` index. Videos: the post leads with a video we
 * play (`content.video_embed`, stored by `leadVideoOf`; "" none, null not derived yet), on 3Speak for
 * that filter (`threeSpeakUrlPattern`); about 1 post in 16, read by the `created_at` order.
 */
export function scopeFilter(scope: PostScope): Prisma.Sql {
  if (scope.kind === "community") return Prisma.sql`AND c.community = ${scope.name}`;
  if (scope.kind === "author") return Prisma.sql`AND c.author = ${scope.name}`;
  if (scope.kind === "topic") return Prisma.sql`AND ${NOT_CROSS_POST} AND c.tags @> ARRAY[${scope.tag}]::text[]`;
  if (scope.kind === "videos") {
    return scope.source === "3speak"
      ? Prisma.sql`AND ${NOT_CROSS_POST} AND c.video_embed <> '' AND c.video_embed ~ ${threeSpeakUrlPattern()}`
      : Prisma.sql`AND ${NOT_CROSS_POST} AND c.video_embed <> ''`;
  }
  return Prisma.sql`AND ${NOT_CROSS_POST}`;
}

/**
 * The feed rule for cross-posts (docs/RECOMMENDER.md "Cross-posts"): a cross-post is shown, as its
 * original, only where its community or its author is the point (a community's feeds, the author's
 * profile, Following and the Blog view, which are entries of followed accounts). Everywhere else
 * (home Hot and New, For you, New users, topics, Videos, search, the sitemap) it is left out, so a
 * post is never counted, ranked or listed twice. ANDed over POSTS_WITH_COMMUNITY's `c`.
 */
export const NOT_CROSS_POST = Prisma.sql`c.cross_post_author IS NULL`;

/** A feed row: the columns the card needs, already joined. */
export interface PostRow {
  id: number;
  author: string;
  permlink: string;
  title: string;
  excerpt: string | null;
  /** Only selected while `excerpt` is not derived yet (see `backfillExcerpts`). */
  body: string | null;
  image: string | null;
  /** Every stored picture, the cover first (`content.images`), for the card's gallery; absent where a query does not read it. */
  images?: string[] | null;
  /** `content.video_embed`: the video the body leads with ("" none, null not derived yet). */
  video_embed: string | null;
  community: string | null;
  community_title: string | null;
  topic: string | null;
  created_at: Date;
  reply_count: number;
  // int from like_count; typed wide in case the column grows to bigint.
  like_count: number | bigint;
  pending_payout_hbd: bigint;
  payout_hbd: bigint;
  /** Reblogs in our index; absent (or null) for a post read from the chain. */
  reblog_count?: number | null;
  /** Feeds of entries only (`entriesPage`): whether the post is there on its own, and who reblogged it, oldest first. */
  authored?: boolean;
  rebloggers?: string[] | null;
  /** The post this one cross-posts (`content.cross_post_*`), null for an ordinary post. */
  cross_post_author: string | null;
  cross_post_permlink: string | null;
  /** The author's stored raw reputation (`account_age`), null when we hold none: display only. */
  author_reputation: bigint | null;
  /** Set by `withCrossPostOriginals` on a row now carrying its original's content: the cross-post itself. */
  cross_post?: CrossPostRow;
}

/** The cross-post a row stands for once its original's content replaced its own. */
interface CrossPostRow {
  author: string;
  permlink: string;
  community: string | null;
  community_title: string | null;
  created_at: Date;
}

const POST_COLUMNS = Prisma.sql`c.id, c.author, c.permlink, c.title, c.excerpt,
  CASE WHEN c.excerpt IS NULL THEN c.body END AS body,
  c.images[1] AS image, c.images, c.video_embed, c.community, m.title AS community_title, c.tags[1] AS topic, c.created_at,
  c.reply_count, COALESCE(l.count, 0) AS like_count, c.pending_payout_hbd, c.payout_hbd,
  ${REBLOG_COUNT_COLUMN} AS reblog_count, c.cross_post_author, c.cross_post_permlink,
  ${AUTHOR_REPUTATION_COLUMN} AS author_reputation`;

const LIKE_COUNT_JOIN = Prisma.sql`LEFT JOIN like_count l ON l.author = c.author AND l.permlink = c.permlink`;

/**
 * The ONE place a feed row becomes a PostSummary. Add a card field or rule here and nowhere else.
 * `asOf` is when the page was computed: payout state is relative to it.
 */
export function toPostSummary(row: PostRow, asOf: Date): PostSummary {
  const excerpt = row.excerpt ?? excerptOf(row.body ?? "");
  const lead = postVideoOf(row.video_embed);
  const still = row.image ?? lead?.still ?? null;
  const thumbnailUrl = still === null ? null : proxiedImageUrl(still);
  const video = lead?.video ?? null;
  const images = cardGalleryOf(row.images, video);
  const topic = row.community === null && row.topic ? toTopicRef(row.topic) : null;
  return {
    id: row.id,
    author: toUserRef(row.author),
    ...(row.author_reputation === null ? {} : { authorReputation: reputationScore(row.author_reputation) }),
    permlink: row.permlink,
    url: routes.post(row.author, row.permlink),
    title: row.title.trim(),
    excerpt,
    thumbnailUrl,
    ...(images ? { images } : {}),
    video,
    community: row.community === null ? null : toCommunityRef(row.community, row.community_title),
    topic,
    createdAt: row.created_at.toISOString(),
    replyCount: row.reply_count,
    likeCount: Number(row.like_count),
    payout: payoutDisplay(
      { createdAt: row.created_at, pendingPayoutHbd: row.pending_payout_hbd, payoutHbd: row.payout_hbd },
      asOf,
    ),
    mobileMedia: mobileMediaOf(thumbnailUrl, excerpt, video),
    ...(row.reblog_count === null || row.reblog_count === undefined ? {} : { reblogCount: Number(row.reblog_count) }),
    ...withRebloggedBy(row),
    ...(row.cross_post ? { crossPost: toCrossPostHeader(row.cross_post) } : {}),
  };
}

/** The "Cross-posted by" line of a card or page (src/domain/cross-post). */
function toCrossPostHeader(crossPost: CrossPostRow): CrossPostHeader {
  return {
    by: toUserRef(crossPost.author),
    community: crossPost.community === null ? null : toCommunityRef(crossPost.community, crossPost.community_title),
    createdAt: crossPost.created_at.toISOString(),
    url: routes.post(crossPost.author, crossPost.permlink),
  };
}

/** What a cross-post row says about itself, before its original's content replaces it. */
const crossPostRowOf = (row: PostRow): CrossPostRow => ({
  author: row.author,
  permlink: row.permlink,
  community: row.community,
  community_title: row.community_title,
  created_at: row.created_at,
});

/**
 * Cross-posts in a page of feed rows, replaced by their originals (src/domain/cross-post): each row
 * that cross-posts a post keeps its id and feed fields (the list key, "Reblogged by") and takes the
 * original's content and counts, with the cross-post as `cross_post`. Originals come from the mirror
 * (the public rule, and not themselves cross-posts) in one query, the rest from HafSQL by key in one
 * read (the pure form of the same rule). A cross-post whose original is missing, hidden or
 * unreadable is left out, and so is one whose original is already on the page (the original, or an
 * earlier cross-post of it): one card per post. Run after the page's cursor is taken.
 */
async function withCrossPostOriginals<Row extends PostRow>(rows: readonly Row[]): Promise<Row[]> {
  const wanted = [
    ...new Map(
      rows.flatMap((row) =>
        row.cross_post_author && row.cross_post_permlink
          ? [[contentKey(row.cross_post_author, row.cross_post_permlink), { author: row.cross_post_author, permlink: row.cross_post_permlink }] as const]
          : [],
      ),
    ).values(),
  ];
  if (wanted.length === 0) return [...rows];
  const originals = await originalRows(wanted);
  const shown = new Set(rows.flatMap((row) => (row.cross_post_author ? [] : [contentKey(row.author, row.permlink)])));
  return rows.flatMap((row) => {
    if (!row.cross_post_author || !row.cross_post_permlink) return [row];
    const key = contentKey(row.cross_post_author, row.cross_post_permlink);
    const original = originals.get(key);
    if (!original || shown.has(key)) return [];
    shown.add(key);
    return [{ ...row, ...original, id: row.id, cross_post: crossPostRowOf(row) }];
  });
}

/** The visible, non-cross-post root posts among `keys`, mirror first, else HafSQL; keyed with `contentKey`. */
async function originalRows(keys: readonly { author: string; permlink: string }[]): Promise<Map<string, PostRow>> {
  const mirrored = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    JOIN unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      ON c.author = k.author AND c.permlink = k.permlink
    WHERE ${IS_PUBLIC_POST} AND ${NOT_CROSS_POST}`;
  const found = new Map(mirrored.map((row) => [contentKey(row.author, row.permlink), row]));
  // The mirror holds every recent post: a key it lacks is older (or not a post); ask HafSQL once.
  const missing = keys.filter(({ author, permlink }) => !found.has(contentKey(author, permlink)));
  if (missing.length === 0) return found;
  try {
    const chains = await chainContentByKeys(missing);
    shortenOnFallback(...[...chains.values()].map((chain) => chain.source));
    const rows = await chainPostRows(
      [...chains.values()].flatMap((chain) => (chain.parentAuthor === "" && chain.record?.kind === "POST" && !chain.deleted ? [{ chain, record: chain.record }] : [])),
    );
    for (const row of rows) if (!isHiddenPost(row) && !row.cross_post_author) found.set(contentKey(row.author, row.permlink), row);
  } catch {
    // HafSQL and the Hive API both failed: those cross-posts are left out of this page.
  }
  return found;
}

/** The card's "Reblogged by" line, for rows of a feed of entries. */
function withRebloggedBy(row: PostRow): { rebloggedBy?: PostSummary["rebloggedBy"] } {
  const rebloggedBy = row.authored === undefined ? undefined : rebloggedByOf(row.rebloggers ?? null, row.authored);
  return rebloggedBy ? { rebloggedBy } : {};
}

/** A post page's row: a feed row plus what only the page needs. */
export interface PostDetailRow extends PostRow {
  source_body: string;
  tags: string[];
  edited_at: Date | null;
  moderation: number | null;
  community_nsfw: boolean | null;
  deleted: boolean;
}

/**
 * The ONE place a post row becomes a PostDetail: `toPostSummary` plus the rendered body and the
 * page's fields. `render` is the content renderer (`getContentRenderer("post")`).
 */
export function toPostDetail(row: PostDetailRow, asOf: Date, render: BodyRender): PostDetail {
  const summary = toPostSummary(row, asOf);
  const visibility = visibilityOf(row.moderation, row.tags.includes("nsfw") || row.community_nsfw === true);
  const withoutLeadVideo = postLayoutOf({ video: summary.video, visibility }) === "watch";
  return {
    ...summary,
    bodyHtml: render(row.source_body, { leadStill: leadStillOf(row.source_body, row.image), withoutLeadVideo }),
    tags: row.tags.map(toTopicRef),
    editedAt: displayedEditTime(row.created_at, row.edited_at),
    visibility,
    payoutDaysLeft: payoutDaysLeft(row.created_at, asOf),
    asOf: asOf.toISOString(),
  };
}

/**
 * Post pages (`/@author/permlink`), cached across requests:
 * - revalidate 2 min: payout, reply and like counts move; an edit reaches the mirror within one
 *   full ingest pass (5 min) anyway. Each URL costs at most one mirror query (and, for a post
 *   outside the mirror, one HafSQL key lookup) per 2 minutes however many people read it, and the
 *   body is rendered once per entry, not per request.
 * - expire 1 h: an idle entry is dropped, so the in-memory cache holds the posts people read.
 * - stale 1 min: the client router may reuse a visited page that long.
 * Unknown URLs are cached too (as null), so junk URLs cannot turn into a stream of HafSQL lookups.
 */
const POST_PAGE_CACHE_LIFE = { stale: 60, revalidate: 120, expire: 3_600 } as const;
/** Tag for on-demand invalidation of one post page (e.g. after its author edits it here). */
export const postCacheTag = (author: string, permlink: string) => `post:${author}/${permlink}`;

/**
 * Expires one post's page at once, and every posts feed: `soon` serves the old feeds once more
 * while they refresh (a new or edited post can wait a moment), `now` waits for fresh ones (a
 * deleted post must not be shown again). Server Actions only (updateTag).
 */
export function invalidatePost(author: string, permlink: string, feeds: "soon" | "now"): void {
  updateTag(postCacheTag(author, permlink));
  if (feeds === "now") updateTag(POSTS_CACHE_TAG);
  else revalidateTag(POSTS_CACHE_TAG, "max");
}

/**
 * What `/@author/permlink` shows, or null for an unknown or deleted post: the root post, read from
 * our mirror first and from HafSQL by key when the mirror does not hold it (so any Hive post URL
 * works); for a reply's URL, its root post with the reply in focus. Throws when the mirror misses
 * and HafSQL fails; `ReadRefusedError` when the chain reads were refused now (the page catches it).
 */
export async function getPostPage(author: string, permlink: string): Promise<PostPage | null> {
  await connection();
  if (!isAccountName(author) || !isPermlink(permlink)) return null;
  return unlessRefused("post.page", await cachedPostPage(author, permlink));
}

async function cachedPostPage(author: string, permlink: string): Promise<PostPage | null | Refused> {
  "use cache";
  cacheLife(POST_PAGE_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG, postCacheTag(author, permlink));
  return refusable("post.page", () => readPostPage(author, permlink), REFUSED);
}

async function readPostPage(author: string, permlink: string): Promise<PostPage | null> {
  const asOf = new Date();
  const render = await getContentRenderer("post");
  const mirrored = await mirroredPostRow(author, permlink);
  if (mirrored) return mirrored.deleted ? null : ((await crossPostPage(mirrored)) ?? { post: toPostDetail(mirrored, asOf, render), focus: null });

  const chain = await chainContentByKey(author, permlink);
  shortenOnFallback(chain?.source);
  if (!chain || chain.deleted) return null;
  // A snap, or a reply in a snap's thread (its root is a container): the snap page serves it (snap.data.ts).
  if (SNAP_CONTAINERS.includes(chain.rootAuthor) && chain.parentAuthor !== "") return null;
  if (chain.parentAuthor === "" && chain.record) {
    const row = await chainPostRow(chain, chain.record);
    return (await crossPostPage(row)) ?? { post: toPostDetail(row, asOf, render), focus: null };
  }
  // A reply: the page is its root post, focused on it.
  const root = await rootPostRow(chain.rootAuthor, chain.rootPermlink);
  if (!root || root.deleted) return null;
  return { post: toPostDetail(root, asOf, render), focus: { author, permlink } };
}

/**
 * A cross-post's page (src/domain/cross-post): its original's page (body, comments, canonical URL)
 * with the "Cross-posted by" line. Null for an ordinary post, and when the original is gone or is
 * not a plain root post: the cross-post's own page (its lead line links to the original) is shown.
 */
async function crossPostPage(row: PostDetailRow): Promise<PostPage | null> {
  if (!row.cross_post_author || !row.cross_post_permlink) return null;
  if (!isAccountName(row.cross_post_author) || !isPermlink(row.cross_post_permlink)) return null;
  const original = await cachedPostPage(row.cross_post_author, row.cross_post_permlink);
  if (!original || original === REFUSED || original.focus !== null || original.post.crossPost) return null;
  return { post: { ...original.post, crossPost: toCrossPostHeader(crossPostRowOf(row)) }, focus: null };
}

const DETAIL_COLUMNS = Prisma.sql`${POST_COLUMNS}, c.body AS source_body, c.tags, c.edited_at, c.moderation,
  m.is_nsfw AS community_nsfw, c.deleted`;

/** A root post from the mirror (deleted ones too, so the caller can say "gone"), by its unique key. */
async function mirroredPostRow(author: string, permlink: string): Promise<PostDetailRow | null> {
  const [row] = await mirroredPostRows([{ author, permlink }]);
  return row ?? null;
}

/** Root posts from the mirror by key, deleted ones too, in one query; a key the mirror lacks is absent. */
async function mirroredPostRows(keys: readonly { author: string; permlink: string }[]): Promise<PostDetailRow[]> {
  if (keys.length === 0) return [];
  return getDb().$queryRaw<PostDetailRow[]>`
    SELECT ${DETAIL_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    JOIN unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      ON c.author = k.author AND c.permlink = k.permlink
    WHERE c.kind = 'POST'`;
}

/** A thread's root post: from the mirror, else from HafSQL. Null when it is not a root post. */
async function rootPostRow(author: string, permlink: string): Promise<PostDetailRow | null> {
  const mirrored = await mirroredPostRow(author, permlink);
  if (mirrored) return mirrored;
  const chain = await chainContentByKey(author, permlink);
  shortenOnFallback(chain?.source);
  return chain && chain.parentAuthor === "" && chain.record ? chainPostRow(chain, chain.record) : null;
}

/**
 * Root posts by key, in the order given: from the mirror in one query, the rest from HafSQL in
 * one keyed read (`chainContentByKeys`). A key that is not a root post is left out. For short
 * lists of known keys (a community's pinned posts), where one read per key would open one HafSQL
 * connection each.
 */
async function rootPostRowsByKeys(keys: readonly { author: string; permlink: string }[]): Promise<PostDetailRow[]> {
  const mirrored = new Map((await mirroredPostRows(keys)).map((row) => [contentKey(row.author, row.permlink), row]));
  const missing = keys.filter(({ author, permlink }) => !mirrored.has(contentKey(author, permlink)));
  const chains = missing.length === 0 ? new Map<string, ChainContent>() : await chainContentByKeys(missing);
  shortenOnFallback(...[...chains.values()].map((chain) => chain.source));
  const fromChain = await chainPostRows(
    [...chains.values()].flatMap((chain) => (chain.parentAuthor === "" && chain.record ? [{ chain, record: chain.record }] : [])),
  );
  const byKey = new Map([...mirrored, ...fromChain.map((row) => [contentKey(row.author, row.permlink), row] as const)]);
  return keys.flatMap(({ author, permlink }) => byKey.get(contentKey(author, permlink)) ?? []);
}

/** A post read from HafSQL as the row the mirror would give (`chainPostRows` for one). */
async function chainPostRow(chain: ChainContent, record: ContentRecord): Promise<PostDetailRow> {
  const [row] = await chainPostRows([{ chain, record }]);
  return row;
}

/**
 * Posts read from HafSQL as the rows the mirror would give: the communities' titles and NSFW flags
 * from our community mirror, the likes from our likes index and the authors' reputations from
 * `account_age`, one query each for the batch. The
 * same mapper turns them into PostDetails or PostSummaries.
 */
async function chainPostRows(posts: readonly { chain: ChainContent; record: ContentRecord }[]): Promise<PostDetailRow[]> {
  if (posts.length === 0) return [];
  const names = [...new Set(posts.flatMap(({ record }) => (record.community === null ? [] : [record.community])))];
  const [communities, likes, reblogs, reputations] = await Promise.all([
    names.length === 0
      ? []
      : getDb().community.findMany({ where: { name: { in: names } }, select: { name: true, title: true, isNsfw: true } }),
    likeCounts(posts.map(({ record }) => record)),
    reblogCounts(posts.map(({ record }) => record)),
    storedReputations(posts.map(({ record }) => record.author)),
  ]);
  const byName = new Map(communities.map((community) => [community.name, community]));
  return posts.map(({ chain, record }) =>
    toChainPostRow(chain, record, record.community === null ? undefined : byName.get(record.community), likes, reputations, reblogs),
  );
}

/** A post read from the chain as the row the mirror would give (the ONE such mapper; exported for its parity test). */
export function toChainPostRow(
  chain: ChainContent,
  record: ContentRecord,
  community: { title: string; isNsfw: boolean } | undefined,
  likes: ReadonlyMap<string, number>,
  reputations: ReadonlyMap<string, bigint>,
  reblogs: ReadonlyMap<string, number>,
): PostDetailRow {
  return {
    // Not in our mirror: HafSQL's id is the stable key instead.
    id: record.sourceId,
    author: record.author,
    permlink: record.permlink,
    title: record.title,
    excerpt: record.excerpt,
    body: null,
    image: record.images[0] ?? null,
    images: record.images,
    video_embed: record.videoEmbed,
    community: record.community,
    community_title: community?.title ?? null,
    topic: record.tags[0] ?? null,
    created_at: record.createdAt,
    reply_count: chain.replyCount,
    like_count: likes.get(contentKey(record.author, record.permlink)) ?? 0,
    pending_payout_hbd: record.pendingPayoutHbd,
    payout_hbd: record.payoutHbd,
    // As REBLOG_COUNT_COLUMN on a mirrored post: our index's count, 0 when it has none.
    reblog_count: reblogs.get(contentKey(record.author, record.permlink)) ?? 0,
    cross_post_author: record.crossPost?.author ?? null,
    cross_post_permlink: record.crossPost?.permlink ?? null,
    author_reputation: reputations.get(record.author) ?? null,
    source_body: record.body,
    tags: record.tags,
    edited_at: record.editedAt,
    moderation: chain.moderation,
    community_nsfw: community?.isNsfw ?? null,
    deleted: record.deleted,
  };
}

/**
 * One page of a public posts feed (`scope`: home, a community, a topic) in `sort` order, after
 * `cursor` (null for the first page). Cached across requests per scope; see the module comment.
 */
export async function getPostFeed(sort: PostSort, cursor: string | null, scope: PostScope = ALL_POSTS): Promise<PostFeedPage> {
  await connection();
  if (scope.kind === "author") return getAuthorPosts(scope.name, cursor);
  if (sort === "new" && continuesOnChain(scope)) return cachedScopeArchive(scope, decodeArchiveCursor(cursor));
  return cachedPostFeed(sort, decodeCursor(sort, cursor), scope);
}

// ---------------------------------------------------------------------------------------------
// A community's or a topic's New: the mirror, then the chain

/**
 * One page of a community's or a topic's New after `cursor` (`ArchiveCursor`; null for the first
 * page), through the one pager the author's posts use (`archivePage`): the mirror's posts first
 * (New's query and rule), then, past the mirror's window, HafSQL by key (`scopeChainPage`, the Hive
 * API when HafSQL cannot answer), mapped to the same rows and cards. The first page is the mirror's
 * alone (`fillFirstPage: false`), so a page never waits on HafSQL: when it holds less than a page,
 * the feed streams the next one in (`ScopedPostFeed`). Rules on chain rows (the pure form of
 * IS_PUBLIC_POST and the scope's filter): `scopeChainRows`. Mirror pages are cached like New;
 * chain pages, which change only by an edit, a payout or a moderator, like an author's older pages.
 */
async function cachedScopeArchive(scope: ArchiveScope, cursor: ArchiveCursor | null): Promise<PostFeedPage> {
  "use cache";
  // A page that starts in the mirror moves like New; one wholly past it hardly changes.
  cacheLife(cursor?.phase === "chain" ? CHAIN_PAGE_CACHE_LIFE : NEW_FEED_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const asOf = new Date();
  const page = await archivePage<PostRow, PostDetailRow>(
    cursor,
    POST_PAGE_SIZE,
    {
      mirror: (after, limit) => getDb().$queryRaw<PostRow[]>`
        SELECT ${POST_COLUMNS}
        FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
        WHERE ${IS_PUBLIC_POST} ${scopeFilter(scope)}
          ${after ? Prisma.sql`AND (c.created_at, c.id) < (${after.createdAt}, ${after.id})` : Prisma.empty}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ${limit}`,
      chain: async (after, limit) => {
        const chainPage = await scopeChainPage(scope, after, limit);
        if (chainPage === null) return null;
        const { items, next } = chainPage;
        shortenOnFallback(...items.map(({ source }) => source));
        return { items: scopeChainRows(scope, await chainPostRows(chainPosts(items))), next };
      },
    },
    { fillFirstPage: cursor !== null },
  );
  // A page whose chain part could not be read is kept only briefly, then read again.
  if (page.chainUnavailable) shortenOnFallback("fallback");
  return {
    posts: (await withCrossPostOriginals([...page.mirror, ...page.chain])).map((row) => toPostSummary(row, asOf)),
    nextCursor: page.nextCursor && encodeArchiveCursor(page.nextCursor),
    asOf: asOf.toISOString(),
    ...(page.chainUnavailable ? { degraded: true as const } : {}),
  };
}

/** The root posts among chain reads, with their records (what `chainPostRows` maps). */
const chainPosts = (items: readonly ChainContent[]) =>
  items.flatMap((chain) => (chain.parentAuthor === "" && chain.record?.kind === "POST" && !chain.deleted ? [{ chain, record: chain.record }] : []));

/**
 * A scope's chain rows as its mirror query would keep them: the public rule (`isHiddenPost`: deleted,
 * NSFW by tag or community, every moderation reason hivemind reports), the scope itself checked on
 * the post's own record (its community; its normalised tags, as `c.tags @>`), and, on a topic, no
 * cross-posts (NOT_CROSS_POST; a community keeps them, shown as their originals). Pure.
 */
export function scopeChainRows<Row extends PostDetailRow>(scope: ArchiveScope, rows: readonly Row[]): Row[] {
  return rows.filter(
    (row) =>
      !isHiddenPost(row) &&
      (scope.kind === "community" ? row.community === scope.name : row.tags.includes(scope.tag) && row.cross_post_author === null),
  );
}

// ---------------------------------------------------------------------------------------------
// An author's posts (their profile)

/**
 * Recent pages (from the mirror) revalidate like New; pages past the mirror read HafSQL, change
 * only by an edit, a payout or a moderator, and are cached longer (`CHAIN_PAGE_CACHE_LIFE`, also a
 * community's and a topic's older pages), so paging back through a busy profile or community costs
 * the shared node two indexed queries per page per 10 minutes.
 */
const AUTHOR_RECENT_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 600 } as const;
const CHAIN_PAGE_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;

/**
 * One page of `account`'s root posts, newest first, after `cursor` (`ArchiveCursor`; null for the
 * first page): our mirror for the recent pages, then HafSQL by author past it (`archivePage`), both
 * mapped by `toPostSummary`. Others see what the public feeds would show (IS_PUBLIC_POST, or its
 * pure form `visibilityOf` for posts read from the chain); with `own` (the profile's owner, from the
 * session) every post that is not deleted. When a page needs HafSQL and it cannot answer, the page
 * has what the mirror gave and `degraded`, and its cursor tries the chain again.
 */
export async function getAuthorPosts(account: string, cursor: string | null, own = false): Promise<PostFeedPage> {
  await connection();
  if (!isAccountName(account)) return { posts: [], nextCursor: null, asOf: new Date().toISOString() };
  return cachedAuthorPosts(account, decodeArchiveCursor(cursor), own);
}

async function cachedAuthorPosts(account: string, cursor: ArchiveCursor | null, own: boolean): Promise<PostFeedPage> {
  "use cache";
  cacheLife(cursor?.phase === "chain" ? CHAIN_PAGE_CACHE_LIFE : AUTHOR_RECENT_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const asOf = new Date();
  const visible = own ? IS_OWN_POST : IS_PUBLIC_POST;
  const page = await archivePage<PostRow, PostDetailRow>(cursor, POST_PAGE_SIZE, {
    mirror: (after, limit) => getDb().$queryRaw<PostRow[]>`
      SELECT ${POST_COLUMNS}
      FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
      WHERE ${visible} ${scopeFilter({ kind: "author", name: account })}
        ${after ? Prisma.sql`AND (c.created_at, c.id) < (${after.createdAt}, ${after.id})` : Prisma.empty}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ${limit}`,
    chain: async (after, limit) => {
      const chain = await authorChainPage(account, "post", after, limit);
      if (chain === null) return null;
      const { items, nextBeforeId } = chain;
      shortenOnFallback(...items.map(({ content }) => content.source));
      const rows = await chainPostRows(items.flatMap(({ content }) => (content.record ? [{ chain: content, record: content.record }] : [])));
      return { items: own ? rows : rows.filter((row) => !isHiddenPost(row)), next: afterId(nextBeforeId) };
    },
  });
  // A page whose chain part could not be read is kept only briefly, then read again.
  if (page.chainUnavailable) shortenOnFallback("fallback");
  return {
    posts: (await withCrossPostOriginals([...page.mirror, ...page.chain])).map((row) => toPostSummary(row, asOf)),
    nextCursor: page.nextCursor && encodeArchiveCursor(page.nextCursor),
    asOf: asOf.toISOString(),
    ...(page.chainUnavailable ? { degraded: true as const } : {}),
  };
}

/**
 * One page of `account`'s blog as Hive front-ends show it (the profile's Blog view), as hivemind's
 * blog has it: its posts that are on its blog (`ON_AUTHORS_BLOG`: every post outside communities, and
 * the community posts it reblogged itself, e.g. with "Also show on my blog") and the posts it
 * reblogged, each once, newest first by when it reached the blog (`entriesPage`; its own post at its
 * creation, never labelled "Reblogged by" itself), from the mirror and our reblog index (30 days; older
 * pages are the Posts view's, which reaches HafSQL and lists every post). Others' posts carry the
 * "Reblogged by" line. Public and cached like the author's recent pages; what others see
 * (IS_PUBLIC_POST), for the owner too.
 */
export async function getAuthorBlog(account: string, cursor: string | null): Promise<PostFeedPage> {
  await connection();
  if (!isAccountName(account)) return { posts: [], nextCursor: null, asOf: new Date().toISOString() };
  const after = decodeCursor("new", cursor);
  return cachedAuthorBlog(account, after?.sort === "new" ? after : null);
}

async function cachedAuthorBlog(account: string, cursor: Extract<FeedCursor, { sort: "new" }> | null): Promise<PostFeedPage> {
  "use cache";
  cacheLife(AUTHOR_RECENT_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  return entriesPage(cursor, Prisma.sql`${authoredEntries([account], ON_AUTHORS_BLOG)} UNION ALL ${reblogEntries([account], [account])}`);
}

/**
 * Posts by key from the mirror, as cards, keyed with `contentKey` (a missing key is not a mirrored
 * root post, or not visible: IS_PUBLIC_POST, or with `own` the author's own rule for their posts).
 * For lists of known keys (an account's likes).
 */
export async function mirroredPostSummaries(
  keys: readonly { author: string; permlink: string }[],
  asOf: Date,
  viewer: string | null = null,
): Promise<Map<string, PostSummary>> {
  if (keys.length === 0) return new Map();
  const rows = await getDb().$queryRaw<(PostRow & { visible: boolean })[]>`
    SELECT ${POST_COLUMNS}, (${IS_PUBLIC_POST}) AS visible
    FROM unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
    JOIN content c ON c.author = k.author AND c.permlink = k.permlink
    LEFT JOIN community m ON m.name = c.community ${LIKE_COUNT_JOIN}
    WHERE ${IS_OWN_POST}`;
  return new Map(
    rows.filter((row) => row.visible || row.author === viewer).map((row) => [contentKey(row.author, row.permlink), toPostSummary(row, asOf)]),
  );
}

/**
 * Root posts read from the chain (`chainContentByKeys`), as cards keyed with `contentKey`; hidden
 * ones are left out unless `viewer` wrote them (the pure form of the same rules).
 */
export async function chainPostSummaries(
  chains: readonly ChainContent[],
  asOf: Date,
  viewer: string | null = null,
): Promise<Map<string, PostSummary>> {
  const rows = await chainPostRows(
    chains.flatMap((chain) => (chain.record?.kind === "POST" && !chain.deleted ? [{ chain, record: chain.record }] : [])),
  );
  return new Map(
    rows
      .filter((row) => row.author === viewer || !isHiddenPost(row))
      .map((row) => [contentKey(row.author, row.permlink), toPostSummary(row, asOf)]),
  );
}

/** The pure form of IS_PUBLIC_POST for a row read from the chain: deleted, NSFW or any moderation reason. */
const isHiddenPost = (row: PostDetailRow) =>
  row.deleted || visibilityOf(row.moderation, row.tags.includes("nsfw") || row.community_nsfw === true).hidden;

async function cachedPostFeed(sort: PostSort, cursor: FeedCursor | null, scope: PostScope): Promise<PostFeedPage> {
  "use cache";
  cacheLife(sort === "new" ? NEW_FEED_CACHE_LIFE : HOT_FEED_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  return sort === "new"
    ? newPage(cursor?.sort === "new" ? cursor : null, scopeFilter(scope))
    : hotPage(cursor?.sort === "hot" ? cursor : null, scope);
}

/**
 * New: newest first, keyset on (created_at, id). `narrowedBy` is an extra `AND …` over `c`: a
 * scope's filter (`scopeFilter`), or the Following feed's authors (src/domain/feed/following.data.ts,
 * which calls this per user, uncached). Never cached here: `cachedPostFeed` caches public scopes.
 */
export async function newPage(
  cursor: Extract<FeedCursor, { sort: "new" }> | null,
  narrowedBy: Prisma.Sql = Prisma.empty,
): Promise<PostFeedPage> {
  const asOf = new Date();
  const after = cursor
    ? Prisma.sql`AND (c.created_at, c.id) < (${new Date(cursor.createdAt)}, ${cursor.id})`
    : Prisma.empty;
  const rows = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    WHERE ${IS_PUBLIC_POST} ${narrowedBy} ${after}
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT ${POST_PAGE_SIZE + 1}`;
  const page = rows.slice(0, POST_PAGE_SIZE);
  const last = page.at(-1);
  return {
    posts: (await withCrossPostOriginals(page)).map((row) => toPostSummary(row, asOf)),
    nextCursor:
      rows.length > POST_PAGE_SIZE && last
        ? encodeCursor({ sort: "new", createdAt: last.created_at.toISOString(), id: last.id })
        : null,
    asOf: asOf.toISOString(),
  };
}

/**
 * Feed entries `(id, at, by)` for the root posts of `authors` in the mirror (only those that also
 * match `only`, a condition over `c`: the Blog view's `ON_AUTHORS_BLOG`): each post at its creation
 * time, with no reblogger. With `reblogEntries` (src/domain/reblog/reblog.data.ts), what
 * `entriesPage` reads.
 */
export function authoredEntries(authors: readonly string[], only: Prisma.Sql = Prisma.sql`TRUE`): Prisma.Sql {
  return Prisma.sql`SELECT c.id, c.created_at AS at, NULL::text AS by
    FROM content c WHERE c.kind = 'POST' AND c.author = ANY(${[...authors]}::text[]) AND ${only}`;
}

/**
 * A feed made of entries (the Following feed, a profile's Blog view): `entries` gives rows
 * `(id, at, by)`, a mirrored post's id, when it reached the feed, and the account that reblogged it
 * (NULL when the post is there on its own: its author is followed, or owns the profile). A post with
 * several entries appears ONCE, at its earliest one (as hivemind's own feed does, so a post never
 * moves down the list and a page never repeats one), with its rebloggers oldest first and whether
 * it is there on its own (then no "Reblogged by" line: `rebloggedByOf`). Newest first, keyset on
 * (that time, id) with New's cursor; the public-post rule applies. Per user, never cached here.
 * Entries after the cursor are dropped before grouping: a post's earliest entry is then the same,
 * and anything wholly after the cursor was on an earlier page.
 */
export async function entriesPage(cursor: Extract<FeedCursor, { sort: "new" }> | null, entries: Prisma.Sql): Promise<PostFeedPage> {
  const asOf = new Date();
  const before = cursor ? new Date(cursor.createdAt) : null;
  const rows = await getDb().$queryRaw<(PostRow & { feed_at: Date })[]>`
    WITH entries AS (
      SELECT e.id, e.at, e.by FROM (${entries}) AS e ${before ? Prisma.sql`WHERE e.at <= ${before}` : Prisma.empty}
    ), feed AS (
      SELECT id, min(at) AS at, bool_or(by IS NULL) AS authored,
        array_agg(by ORDER BY at, by) FILTER (WHERE by IS NOT NULL) AS rebloggers
      FROM entries GROUP BY id
    )
    SELECT ${POST_COLUMNS}, f.at AS feed_at, f.authored, f.rebloggers
    FROM feed f JOIN content c ON c.id = f.id
    LEFT JOIN community m ON m.name = c.community ${LIKE_COUNT_JOIN}
    WHERE ${IS_PUBLIC_POST} ${cursor ? Prisma.sql`AND (f.at, f.id) < (${before}, ${cursor.id})` : Prisma.empty}
    ORDER BY f.at DESC, f.id DESC
    LIMIT ${POST_PAGE_SIZE + 1}`;
  const page = rows.slice(0, POST_PAGE_SIZE);
  const last = page.at(-1);
  return {
    posts: (await withCrossPostOriginals(page)).map((row) => toPostSummary(row, asOf)),
    nextCursor:
      rows.length > POST_PAGE_SIZE && last ? encodeCursor({ sort: "new", createdAt: last.feed_at.toISOString(), id: last.id }) : null,
    asOf: asOf.toISOString(),
  };
}

/**
 * Pinned posts: a community's moderators pin a few posts, which its page shows above the feed
 * (Hot only, as Reddit does). The keys come from hivemind (`getCommunityExtras`, cached 15
 * minutes); the posts from our mirror, the rest from HafSQL in one keyed read (pins are often
 * older than the mirror). The public-post rule applies as everywhere: a pinned post that is deleted, NSFW or
 * carries a moderation reason is left out (`visibilityOf`, the pure form of IS_PUBLIC_POST).
 * Cached like a post page, since that is what it reads.
 */
export async function getPinnedPosts(community: string): Promise<PostSummary[]> {
  await connection();
  const extras = await getCommunityExtras(community);
  if (!extras || extras.pinned.length === 0) return [];
  return cachedPinnedPosts(community, extras.pinned);
}

async function cachedPinnedPosts(community: string, keys: { author: string; permlink: string }[]): Promise<PostSummary[]> {
  "use cache";
  cacheLife(POST_PAGE_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  return refusable("post.pinned", () => readPinnedPosts(community, keys), []);
}

async function readPinnedPosts(community: string, keys: { author: string; permlink: string }[]): Promise<PostSummary[]> {
  const asOf = new Date();
  const rows = await rootPostRowsByKeys(keys);
  return rows.flatMap((row) => (row.community !== community || isHiddenPost(row) ? [] : [toPostSummary(row, asOf)]));
}

export type { HotCandidate };

export interface HotCandidates {
  asOf: string;
  candidates: HotCandidate[];
}

/**
 * Every public post of the last HOT_WINDOW_DAYS with its ranking inputs (HOT_INPUT_COLUMNS; no
 * bodies; about 8,000 small rows). Uncached: the feeds read it through `getHotCandidates`; reports
 * call it directly.
 */
export async function loadHotCandidates(asOf: Date, scope: PostScope): Promise<HotCandidate[]> {
  const since = new Date(asOf.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const rows = await getDb().$queryRaw<(HotInputRow & DiscoveryRow)[]>`
    SELECT ${HOT_INPUT_COLUMNS}, ${DISCOVERY_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${DISCOVERY_JOINS}
    WHERE ${IS_PUBLIC_POST} ${scopeFilter(scope)} AND c.created_at > ${since}`;
  return rows.map((row) => ({ ...toHotCandidate(row), ...toDiscoveryFacts(row) }));
}

/**
 * A scope's Hot candidates, cached on their own so every Hot page of that scope in the same half
 * minute ranks the same snapshot. Public data, the same for everyone: the For-you feed ranks the
 * home snapshot per user (src/domain/feed/for-you.data.ts) without caching its result.
 */
export async function getHotCandidates(scope: PostScope): Promise<HotCandidates> {
  "use cache";
  cacheLife(HOT_FEED_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const asOf = new Date();
  return { asOf: asOf.toISOString(), candidates: await loadHotCandidates(asOf, scope) };
}

/**
 * One capped Hot page over a snapshot (`capPage`), ranked with `asOf`. Inside one community the
 * per-community cap is off (`capsCommunities`): the candidates count as in no community, which
 * `capPage` never caps; the per-author cap stays.
 */
function hotPageOf(candidates: readonly HotCandidate[], asOf: Date, cursor: CapCursor, count: number, scope: PostScope) {
  const ranked = rankHot(candidates, asOf);
  const byCommunity = capsCommunities(scope);
  const keys = new Map(candidates.map(({ id, author, community }) => [id, { author, community: byCommunity ? community : null }]));
  return capPage(ranked, keys, cursor, count);
}

const toCapCursor = (cursor: Extract<FeedCursor, { sort: "hot" }> | null): CapCursor =>
  cursor
    ? { after: { score: cursor.score, id: cursor.id }, deferred: cursor.deferred, recent: cursor.recent }
    : START_CAP_CURSOR;

/**
 * Hot: quality × penalty × freshness (src/domain/feed/feed.ts), ranked in memory over the
 * candidates, with the per-author and per-community caps. Every page of one scroll ranks with the
 * first page's `asOf`, so the order stays put while the user reads; the cursor carries the
 * ranking keyset and the cap state.
 */
async function hotPage(cursor: Extract<FeedCursor, { sort: "hot" }> | null, scope: PostScope): Promise<PostFeedPage> {
  const snapshot = await getHotCandidates(scope);
  const asOf = new Date(cursor?.asOf ?? snapshot.asOf);
  const page = hotPageOf(snapshot.candidates, asOf, toCapCursor(cursor), POST_PAGE_SIZE, scope);
  if (page.items.length === 0) return { posts: [], nextCursor: null, asOf: asOf.toISOString() };

  const { after, deferred, recent } = page.cursor;
  return {
    posts: await getPostSummariesByIds(page.items.map(({ id }) => id), asOf),
    nextCursor:
      page.hasMore && after
        ? encodeCursor({ sort: "hot", asOf: asOf.toISOString(), score: after.score, id: after.id, deferred, recent })
        : null,
    asOf: asOf.toISOString(),
  };
}

/**
 * The cards of public posts by mirror id, in the order given. A post deleted (or pruned, or muted)
 * since the ids were ranked is skipped. One query by primary key. Ranked feeds (Hot, For you) use it.
 */
export async function getPostSummariesByIds(ids: readonly number[], asOf: Date): Promise<PostSummary[]> {
  if (ids.length === 0) return [];
  const rows = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    WHERE ${IS_PUBLIC_POST} AND c.id IN (${Prisma.join(ids)})`;
  const byId = new Map((await withCrossPostOriginals(rows)).map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toPostSummary(row, asOf)] : [];
  });
}

/** A post page's DTO cut back to its card (no body), for lists of posts read by key. A new card field must be added here too (the type says so). */
function summaryOf(detail: PostDetail): PostSummary {
  const { id, author, permlink, url, title, excerpt, thumbnailUrl, images, video, community, topic, createdAt, replyCount, likeCount, payout, mobileMedia, reblogCount } = detail;
  return {
    id,
    author,
    permlink,
    url,
    title,
    excerpt,
    thumbnailUrl,
    ...(images === undefined ? {} : { images }),
    video,
    community,
    topic,
    createdAt,
    replyCount,
    likeCount,
    payout,
    mobileMedia,
    ...(reblogCount === undefined ? {} : { reblogCount }),
  };
}

/**
 * The cards of root posts by key, in the order given (the Saved page): from the mirror in one
 * query, and a key the mirror no longer holds (older than its retention) from the cached post
 * page (HafSQL by key). Deleted posts and keys that are not root posts are skipped. The viewer's
 * own list, so no public-feed filter: a saved post that was muted later still shows.
 */
export async function getPostSummariesByKeys(keys: readonly { author: string; permlink: string }[], asOf: Date): Promise<PostSummary[]> {
  if (keys.length === 0) return [];
  const rows = await getDb().$queryRaw<PostRow[]>`
    SELECT ${POST_COLUMNS}
    FROM ${POSTS_WITH_COMMUNITY} ${LIKE_COUNT_JOIN}
    JOIN unnest(${keys.map(({ author }) => author)}::text[], ${keys.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      ON c.author = k.author AND c.permlink = k.permlink
    WHERE c.kind = 'POST' AND NOT c.deleted`;
  const byKey = new Map(rows.map((row) => [contentKey(row.author, row.permlink), row]));
  const summaries = await Promise.all(
    keys.map(async ({ author, permlink }) => {
      const row = byKey.get(contentKey(author, permlink));
      if (row) return toPostSummary(row, asOf);
      const page = await getPostPage(author, permlink).catch(() => null);
      return page && page.focus === null ? summaryOf(page.post) : null;
    }),
  );
  return summaries.filter((summary): summary is PostSummary => summary !== null);
}

/** One line of the Hot report: a post, why it scored what it did, and what the caps did. */
export interface HotReportItem {
  rank: number;
  title: string;
  author: string;
  community: string | null;
  replyCount: number;
  inputs: HotCandidate;
  breakdown: HotBreakdown;
  capDeferred: boolean;
  capForced: boolean;
}

/**
 * The first `limit` posts of Hot, as the feed would show them now, with the score breakdown and
 * the caps' effect: for `pnpm feed:report`, not the UI. Uncached; reads the mirror directly.
 */
export async function explainHotFeed(limit: number): Promise<{ asOf: Date; candidates: number; items: HotReportItem[] }> {
  const asOf = new Date();
  const candidates = await loadHotCandidates(asOf, ALL_POSTS);
  const page = hotPageOf(candidates, asOf, START_CAP_CURSOR, limit, ALL_POSTS);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const ids = page.items.map(({ id }) => id);
  const rows =
    ids.length === 0
      ? []
      : await getDb().$queryRaw<{ id: number; title: string; community_title: string | null; reply_count: number }[]>`
          SELECT c.id, c.title, m.title AS community_title, c.reply_count
          FROM ${POSTS_WITH_COMMUNITY} WHERE c.id IN (${Prisma.join(ids)})`;
  const details = new Map(rows.map((row) => [row.id, row]));
  const items = page.items.flatMap((item, index) => {
    const inputs = byId.get(item.id);
    const detail = details.get(item.id);
    if (!inputs || !detail) return [];
    return [
      {
        rank: index + 1,
        title: detail.title.trim(),
        author: inputs.author,
        community: detail.community_title ?? inputs.community,
        replyCount: detail.reply_count,
        inputs,
        breakdown: explainHot(inputs, asOf),
        capDeferred: item.deferred,
        capForced: item.forced,
      },
    ];
  });
  return { asOf, candidates: candidates.length, items };
}

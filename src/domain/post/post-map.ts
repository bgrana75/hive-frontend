import { routes } from "@/config/routes";
import { toCommunityRef } from "@/domain/community/community";
import type { CrossPostHeader } from "@/domain/cross-post/cross-post";
import {
  contentKey,
  displayedEditTime,
  excerptOf,
  leadStillOf,
  payoutDaysLeft,
  payoutDisplay,
  visibilityOf,
} from "@/domain/content/content";
import type { ChainContent, ContentRecord } from "@/domain/content/content-record";
import type { BodyRender } from "@/domain/content/content-renderer";
import { proxiedImageUrl } from "@/domain/media/media";
import { rebloggedByOf } from "@/domain/reblog/reblog";
import { reputationScore, toUserRef } from "@/domain/user/user";

import { mobileMediaOf, postLayoutOf, type PostDetail, type PostSummary } from "./post";
import { cardGalleryOf } from "./post-gallery";
import { postVideoOf } from "./post-video";
import { toTopicRef } from "./topic";

/**
 * A post row (the mirror's, or a chain read as the mirror would give it) and the ONE mappers from it
 * to the DTOs every surface shows (`toPostSummary`, `toPostDetail`, `toChainPostRow`). Pure: the DAL
 * (post.data.ts) and the browser's chain reads (src/client-chain) share them, so a post looks the same
 * however it was read.
 */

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
export interface CrossPostRow {
  author: string;
  permlink: string;
  community: string | null;
  community_title: string | null;
  created_at: Date;
}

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
export function toCrossPostHeader(crossPost: CrossPostRow): CrossPostHeader {
  return {
    by: toUserRef(crossPost.author),
    community: crossPost.community === null ? null : toCommunityRef(crossPost.community, crossPost.community_title),
    createdAt: crossPost.created_at.toISOString(),
    url: routes.post(crossPost.author, crossPost.permlink),
  };
}

/** What a cross-post row says about itself, before its original's content replaces it. */
export const crossPostRowOf = (row: PostRow): CrossPostRow => ({
  author: row.author,
  permlink: row.permlink,
  community: row.community,
  community_title: row.community_title,
  created_at: row.created_at,
});

/** The card's "Reblogged by" line, for rows of a feed of entries. */
export function withRebloggedBy(row: PostRow): { rebloggedBy?: PostSummary["rebloggedBy"] } {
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

/** A post the public feeds leave out: deleted, or hidden by moderation or NSFW (`visibilityOf`). */
export const isHiddenPost = (row: PostDetailRow) =>
  row.deleted || visibilityOf(row.moderation, row.tags.includes("nsfw") || row.community_nsfw === true).hidden;

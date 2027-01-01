import { routes } from "@/config/routes";
import { contentKey, displayedEditTime, excerptOf, leadStillOf, payoutDisplay, visibilityOf } from "@/domain/content/content";
import type { ChainContent } from "@/domain/content/content-record";
import type { BodyRender } from "@/domain/content/content-renderer";
import { toUserRef } from "@/domain/user/user";

import { displayedSnapBody, snapSourceOf, type SnapDetail, type SnapSummary } from "./snap";

/**
 * A snap row (the mirror's, or a chain read as the mirror would give it) and the ONE mappers to the
 * snap DTOs. Pure: the DAL (snap.data.ts) and the browser's chain reads (src/client-chain) share them.
 */

/** A timeline row. */
export interface SnapRow {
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
export interface SnapDetailRow extends SnapRow {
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

/** A snap read from the chain as the row the mirror would give (the ONE such mapper). */
export function toChainSnapRow(chain: ChainContent, likes: ReadonlyMap<string, number>): SnapDetailRow {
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

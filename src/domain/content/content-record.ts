import { crossPostOf, type CrossPostOrigin } from "@/domain/cross-post/cross-post";
import type { ReadSource } from "@/domain/source/source";

import { bridgeEditedAt, bridgeModerationFacts, bridgePayout, bridgeSourceId, bridgeTags, type BridgePost } from "./bridge";
import { detectLanguage } from "./language";
import { moderationOfFacts, type AuthorStandingFacts, type HivemindPostFacts } from "./moderation";
import {
  appOf,
  bodyFingerprint,
  bodyImages,
  communityOf,
  contentImages,
  contentKindOf,
  excerptOf,
  leadVideoOf,
  normaliseTags,
  taggedCommunityOf,
  titleFingerprint,
  toMilliHbd,
  wordCount,
  type ContentKind,
} from "./content";

/**
 * A Hive comment as HafSQL's row gives it, and the ONE mapper from it to what we store and show
 * (`toContentRecord`, `toChainContent`), with a bridge post (Hive API) as the same row
 * (`bridgeLookupRow`). Pure: the DALs (content.data.ts) and the browser's chain reads
 * (src/client-chain) use the same code, so a post read either way is the same DTO.
 */

/** A row of hafsql.comments_table with the columns the mirror reads. */
export interface HafsqlContentRow {
  id: number;
  author: string;
  permlink: string;
  parent_author: string;
  parent_permlink: string;
  title: string | null;
  body: string | null;
  category: string | null;
  tags: unknown;
  metadata: unknown;
  created: Date;
  last_edited: Date | null;
  deleted: boolean;
  pending_payout_value: string | null;
  payout: string | null;
}

/** What we store for a post or snap, before the reply stats the refresh pass adds. */
export interface ContentRecord {
  kind: ContentKind;
  author: string;
  permlink: string;
  sourceId: number;
  parentAuthor: string | null;
  parentPermlink: string | null;
  title: string;
  body: string;
  excerpt: string;
  category: string;
  community: string | null;
  tags: string[];
  /** Snaps: the community their tags name, "" when none (`taggedCommunityOf`); null for posts. */
  snapCommunity: string | null;
  /** "pt" | "en" | "es" | "und" (`detectLanguage`); display and filters only, never ranking. */
  language: string;
  app: string | null;
  appName: string | null;
  images: string[];
  /** The video the body leads with (`leadVideoOf`), "" when none. */
  videoEmbed: string;
  /** Posts: the post this one cross-posts (`crossPostOf`), null for any other post and for snaps. */
  crossPost: CrossPostOrigin | null;
  imageCount: number;
  wordCount: number;
  bodyFingerprint: string;
  /** "" when the title gives none (titleFingerprint returned null); null is "not derived yet". */
  titleFingerprint: string;
  createdAt: Date;
  editedAt: Date | null;
  deleted: boolean;
  pendingPayoutHbd: bigint;
  payoutHbd: bigint;
}

/** Postgres text cannot hold NUL; a few old bodies contain it. */
export const withoutNul = (text: string | null) => (text ?? "").replaceAll("\u0000", "");

/** What `content.title_fingerprint` holds for a title: its fingerprint, or "" when it has none. */
export const storedTitleFingerprint = (title: string) => titleFingerprint(title) ?? "";

/**
 * The ONE place a HafSQL comment row becomes a stored post or snap. Returns null for an ordinary
 * reply. Add a mirrored field or rule here and nowhere else.
 */
export function toContentRecord(row: HafsqlContentRow): ContentRecord | null {
  const kind = contentKindOf(row.parent_author);
  if (kind === null) return null;
  const body = withoutNul(row.body);
  const category = withoutNul(row.category);
  const { app, appName } = appOf(row.metadata);
  return {
    kind,
    author: row.author,
    permlink: row.permlink,
    sourceId: row.id,
    parentAuthor: kind === "SNAP" ? row.parent_author : null,
    parentPermlink: kind === "SNAP" ? row.parent_permlink : null,
    title: kind === "SNAP" ? "" : withoutNul(row.title),
    body,
    excerpt: excerptOf(body),
    category,
    community: communityOf(category),
    tags: normaliseTags(row.tags),
    snapCommunity: kind === "SNAP" ? (taggedCommunityOf(row.tags) ?? "") : null,
    language: detectLanguage(kind === "SNAP" ? "" : withoutNul(row.title), body),
    app,
    appName,
    images: contentImages(row.metadata, body),
    videoEmbed: leadVideoOf(body) ?? "",
    crossPost: kind === "POST" ? crossPostOf({ metadata: row.metadata, body }) : null,
    imageCount: bodyImages(body).length,
    wordCount: wordCount(body),
    bodyFingerprint: bodyFingerprint(body),
    titleFingerprint: storedTitleFingerprint(kind === "SNAP" ? "" : withoutNul(row.title)),
    createdAt: row.created,
    editedAt: row.last_edited,
    deleted: row.deleted,
    pendingPayoutHbd: toMilliHbd(row.pending_payout_value),
    payoutHbd: toMilliHbd(row.payout),
  };
}

/** A Hive comment (post, snap or reply) read from the chain by its key. */
export interface ChainContent {
  /** The post or snap as the mirror would store it; null for an ordinary reply. */
  record: ContentRecord | null;
  author: string;
  permlink: string;
  parentAuthor: string;
  parentPermlink: string;
  rootAuthor: string;
  rootPermlink: string;
  deleted: boolean;
  /** MODERATION mask, from hivemind and the author's standing (0 when hivemind has no row yet). */
  moderation: number;
  /** Replies under it at every depth (hivemind's `children`); 0 when hivemind has no row yet. */
  replyCount: number;
  /** The markdown body (also in `record` for a post or snap; a reply has only this). */
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  /** Milli-HBD, as the mirror stores them. */
  pendingPayoutHbd: bigint;
  payoutHbd: bigint;
  /**
   * Where it was read: HafSQL, or the Hive API fallback (src/server/hafsql/fallback.ts). A fallback read
   * is never written to the mirror (its `record.sourceId` is a stand-in) and is cached shorter.
   */
  source: ReadSource;
}

export interface HafsqlLookupRow extends HafsqlContentRow, HivemindPostFacts, AuthorStandingFacts {
  root_author: string;
  root_permlink: string;
  children: number | null;
}

/** The ONE place a lookup row becomes a ChainContent. */
export function toChainContent(row: HafsqlLookupRow, source: ReadSource): ChainContent {
  return {
    record: toContentRecord(row),
    author: row.author,
    permlink: row.permlink,
    parentAuthor: row.parent_author,
    parentPermlink: row.parent_permlink,
    rootAuthor: row.root_author,
    rootPermlink: row.root_permlink,
    deleted: row.deleted,
    moderation: moderationOfFacts(row, row),
    replyCount: row.children ?? 0,
    body: withoutNul(row.body),
    createdAt: row.created,
    editedAt: row.last_edited,
    pendingPayoutHbd: toMilliHbd(row.pending_payout_value),
    payoutHbd: toMilliHbd(row.payout),
    source,
  };
}

/**
 * A bridge post (the Hive API fallback) as the lookup row HafSQL would give, so it goes through
 * the same mapper. The bridge has no root key for a root post and no id: the root is the post
 * itself, the id a stand-in (`bridgeSourceId`). A deleted post does not exist for the bridge.
 */
export function bridgeLookupRow(post: BridgePost, root: { author: string; permlink: string } | null): HafsqlLookupRow {
  const parentAuthor = post.parent_author ?? "";
  return {
    id: bridgeSourceId(post.author, post.permlink),
    author: post.author,
    permlink: post.permlink,
    parent_author: parentAuthor,
    parent_permlink: post.parent_permlink ?? post.category,
    title: post.title,
    body: post.body,
    category: post.category,
    tags: bridgeTags(post),
    metadata: post.json_metadata,
    created: post.created,
    last_edited: bridgeEditedAt(post),
    deleted: false,
    ...bridgePayout(post),
    root_author: root?.author ?? post.author,
    root_permlink: root?.permlink ?? post.permlink,
    children: post.children,
    ...bridgeModerationFacts(post),
  };
}

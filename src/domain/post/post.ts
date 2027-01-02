import { z } from "zod";

import type { CommunityRef } from "@/domain/community/community";
import type { Degradable } from "@/domain/source/source";
import type { ContentVisibility, PayoutDisplay } from "@/domain/content/content";
import type { EmbedProvider } from "@/domain/content/embed";
// Relative, not "@/": next.config imports this module through src/config/routes.ts, and the
// config loader does not resolve the alias.
import { CAPS } from "../feed/feed";
import type { CrossPostHeader } from "@/domain/cross-post/cross-post";
import type { FeedSource } from "@/domain/reading/reading";
import type { RebloggedBy } from "@/domain/reblog/reblog";
import type { UserRef } from "@/domain/user/user";
// Relative for the same reason as CAPS above.
// Relative: next.config.ts loads this module (through routes.ts) without the @/ alias.
import { fromBase64Url, toBase64Url } from "../../lib/base64url";

/**
 * Posts (root Hive comments): the DTOs a feed receives, the feed sorts and the feed cursors. Pure;
 * runs on the server and in the browser. The DAL is `post.data.ts`; the Hot score and the caps are
 * in src/domain/feed/feed.ts.
 */

/** Feed sort orders, as they appear in the URL (`?sort=new`). The first is the default. */
export const POST_SORTS = ["hot", "new"] as const;
export type PostSort = (typeof POST_SORTS)[number];

export const isPostSort = (value: unknown): value is PostSort =>
  typeof value === "string" && (POST_SORTS as readonly string[]).includes(value);

/** A sort from an untrusted value (a search param); anything unknown is the default. */
export const parsePostSort = (value: unknown): PostSort => (isPostSort(value) ? value : POST_SORTS[0]);

/**
 * The Videos view's filter (`/videos?source=3speak`): every post that leads with a video we play
 * (3Speak, YouTube, a file on an allow-listed host), or only 3Speak's. The first is the default.
 */
export const VIDEO_SOURCES = ["all", "3speak"] as const;
export type VideoSource = (typeof VIDEO_SOURCES)[number];

/** A video filter from an untrusted value (a search param); anything unknown is the default. */
export const parseVideoSource = (value: unknown): VideoSource =>
  typeof value === "string" && (VIDEO_SOURCES as readonly string[]).includes(value) ? (value as VideoSource) : VIDEO_SOURCES[0];

/**
 * Which posts a feed shows: every public post (the home feed), one community's, one topic's
 * (posts carrying the tag, in a community or not), one author's (their profile), or the posts that
 * lead with a video (the Videos section's Videos view, optionally 3Speak's only). Every scope uses
 * the same public-post rule and card; the community and videos scopes drop the per-community cap
 * (inside one community every post shares it; a third of video posts are in 3Speak's community, so
 * it would bury them). An author's feed is newest first only, and reaches past the mirror's 30 days
 * through HafSQL (`getAuthorPosts`). Plain data, so it can be a cache key and cross to the browser.
 */
export type PostScope =
  | { kind: "all" }
  | { kind: "community"; name: string }
  | { kind: "topic"; tag: string }
  | { kind: "author"; name: string }
  | { kind: "videos"; source: VideoSource };

export const ALL_POSTS: PostScope = { kind: "all" };

/** The Videos view with its default filter (every playable video). */
export const VIDEO_POSTS: PostScope = { kind: "videos", source: VIDEO_SOURCES[0] };

/**
 * How a posts feed lays its cards out: the Videos view is a grid of video cards (VideoCard, like a
 * video site), every other feed the list of post cards (PostCard). The ONE decision; the feed, its
 * skeleton and the page read it.
 */
export type FeedLayout = "list" | "grid";
export const feedLayoutOf = (scope: PostScope): FeedLayout => (scope.kind === "videos" ? "grid" : "list");

/**
 * How a post's own page is laid out (docs/UI_DESIGN.md "Watch page"): a post that leads with a video
 * we play is a watch page (the player first and large, then the title, author and actions, the
 * description, more videos); any other post, and a video post whose body is hidden behind a notice
 * (muted, NSFW …), is the article. The ONE decision: the mapper renders the body for it (a watch
 * page's body leaves its lead player out, the page shows it on top) and the page picks its layout.
 */
export type PostLayout = "article" | "watch";
export function postLayoutOf(post: { video: PostVideo | null; visibility: ContentVisibility }): PostLayout {
  return post.video !== null && !post.visibility.hidden ? "watch" : "article";
}

/** Whether a feed applies the per-community cap: not inside one community, where every post shares it, nor in Videos. */
export const capsCommunities = (scope: PostScope) => scope.kind !== "community" && scope.kind !== "videos";

/**
 * The scopes whose New continues past the mirror's window on the chain (`archivePage`, as an
 * author's posts do): a community's and a topic's. Home New, Videos and Hot stay on the mirror
 * (Hot ranks with our own inputs; docs/RECOMMENDER.md "Past the mirror").
 */
export type ArchiveScope = Extract<PostScope, { kind: "community" } | { kind: "topic" }>;

export const continuesOnChain = (scope: PostScope): scope is ArchiveScope => scope.kind === "community" || scope.kind === "topic";

/**
 * A page's scope with the part its query chooses: the Videos view's filter (`?source=`). Other
 * scopes are named by their path alone.
 */
export const scopeWithQuery = (scope: PostScope, query: { source?: unknown }): PostScope =>
  scope.kind === "videos" ? { kind: "videos", source: parseVideoSource(query.source) } : scope;

/**
 * The tabs above a feed, as they appear in the URL (`?sort=following`): the public sorts on every
 * scope, plus on home only Following (posts by the accounts the logged-in user follows, newest
 * first; per user, uncached and unranked: src/domain/feed/following.data.ts), For you (ranked by
 * the logged-in user's interests; per user and uncached: src/domain/feed/for-you.data.ts) and New
 * users (posts by accounts created in the last 1, 3 or 6 months, newest first; public and cached:
 * src/domain/feed/new-users.data.ts).
 */
export const FEED_TABS = [...POST_SORTS, "following", "for-you", "new-users"] as const;
export type FeedTab = (typeof FEED_TABS)[number];

/** The tabs a scope offers: Following, For you and New users only on home (they are about people, not a place); an author's posts only New. */
export const feedTabsOf = (scope: PostScope): readonly FeedTab[] =>
  scope.kind === "all" ? FEED_TABS : scope.kind === "author" ? AUTHOR_FEED_TABS : POST_SORTS;

/** An author's posts (their profile) are newest first only: no ranking of one person's posts. */
const AUTHOR_FEED_TABS: readonly FeedTab[] = ["new"];

export const isFeedTab = (scope: PostScope, value: unknown): value is FeedTab =>
  typeof value === "string" && (feedTabsOf(scope) as readonly string[]).includes(value);

/** A scope's tab from an untrusted value (a search param); anything unknown is the default sort. */
export const parseFeedTab = (scope: PostScope, value: unknown): FeedTab => (isFeedTab(scope, value) ? value : POST_SORTS[0]);

/**
 * Which list a posts feed is, for its impressions (FEED_SOURCES, reading.ts; the measurement report
 * only): home's tab, or the place (community, topic, an author's profile, the Videos view).
 */
export function feedSourceOf(sort: FeedTab, scope: PostScope): FeedSource {
  switch (scope.kind) {
    case "all":
      return sort;
    case "community":
      return "community";
    case "topic":
      return "topic";
    case "author":
      return "profile";
    case "videos":
      return "videos";
  }
}

/** Posts per feed page. */
export const POST_PAGE_SIZE = 20;
/** How far back Hot looks for candidates (RECOMMENDER.md §9: the last 7 days). */
export const HOT_WINDOW_DAYS = 7;

/** A topic (tag) page link, for posts that are in no community. */
export interface TopicRef {
  tag: string;
  url: string;
}

/** What a feed card needs. Every derived value is computed once, in the DAL mapper. */
export interface PostSummary {
  /** Our mirror's row id: stable, unique, the list key. */
  id: number;
  author: UserRef;
  /**
   * The author's Hive reputation score (`reputationScore`), shown after their name; absent when we
   * hold none (an author not stored in `account_age` yet). Display only: no feed rule reads it.
   */
  authorReputation?: number;
  permlink: string;
  url: string;
  title: string;
  /** Plain text, already cut to EXCERPT_MAX_LENGTH; empty when the body is only images. */
  excerpt: string;
  /** Proxied first image (sized by the image loader), or null. With `video`, the video's still. */
  thumbnailUrl: string | null;
  /**
   * The card's picture gallery (`cardGalleryOf`, post-gallery.ts): every picture proxied, the cover first (equal to
   * `thumbnailUrl`), at most CARD_GALLERY_MAX. Present only for a post with two or more pictures and
   * no lead video; absent otherwise (the card shows `thumbnailUrl` alone).
   */
  images?: string[];
  /** The video the post leads with, shown as one on the card (`postVideoOf`); null for any other post. */
  video: PostVideo | null;
  community: CommunityRef | null;
  /** The first tag, when the post is in no community. */
  topic: TopicRef | null;
  /** ISO 8601. */
  createdAt: string;
  replyCount: number;
  /** Likes as displayed (all likes; ranking may weigh them differently). */
  likeCount: number;
  payout: PayoutDisplay;
  /** The approved phone card shows the image OR a three-line excerpt, never both. */
  mobileMedia: "image" | "excerpt" | "none";
  /** Whole days since the author created their Hive account; set only by the New users feed (the card's "New" badge). */
  newAuthorDays?: number;
  /**
   * Reblogs of the post in our index (src/domain/reblog), for the Reblog control's count; absent for a
   * post read from the chain (outside the mirror), whose count we do not hold.
   */
  reblogCount?: number;
  /** Set only in feeds of entries (Following, a profile's Blog view): the account whose reblog brought the post here. */
  rebloggedBy?: RebloggedBy;
  /**
   * Set when this card stands for a cross-post (src/domain/cross-post): every other field is the
   * ORIGINAL post's (its content, counts and address, so likes, votes and comments act on it), and
   * this is the "Cross-posted by" line; `id` stays the cross-post's (the list key). On a post page
   * (the URL of a cross-post), the page is the original's: its body, comments and canonical URL.
   */
  crossPost?: CrossPostHeader;
}

/**
 * A post on its own page: everything the card has, plus the rendered body. Built by the same
 * mapper path as PostSummary (`toPostDetail` extends `toPostSummary`), never a parallel one.
 */
export interface PostDetail extends PostSummary {
  /** The body as sanitised HTML, from the one content renderer. */
  bodyHtml: string;
  /** Every topic tag, as links. The community is not a tag. */
  tags: TopicRef[];
  /** ISO 8601, when the author edited it after publishing; null otherwise. */
  editedAt: string | null;
  /** Shown normally, or collapsed behind a notice (muted, grey author, NSFW …). */
  visibility: ContentVisibility;
  /** Whole days until the payout window closes (0 = today); null once paid out. */
  payoutDaysLeft: number | null;
  /** ISO time the detail was computed at: the reference for payout state and time labels. */
  asOf: string;
}

/** A comment a page is focused on (its permalink was opened): the post page shows its thread. */
export interface CommentFocus {
  author: string;
  permlink: string;
}

/** What `/@author/permlink` shows: the root post, and the comment in focus when the URL is a reply's. */
export interface PostPage {
  post: PostDetail;
  focus: CommentFocus | null;
}

/** One page of a posts feed. */
export interface PostFeedPage extends Degradable {
  posts: PostSummary[];
  /** Opaque; pass back to get the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was computed at: the reference for payout state and time labels. */
  asOf: string;
  /**
   * For you only: the id of the first post shown under "You're caught up" (posts shown lately, after
   * the fresh ones), where the list puts the divider. Absent on every other page.
   */
  caughtUpAt?: number;
}

/**
 * A video a card can play: what the body's facade carries (provider and id, from which the browser
 * builds the player URL with `embedPlayerUrl`), its page and its source's name ("3Speak").
 */
export interface PostVideo {
  provider: EmbedProvider;
  id: string;
  url: string;
  name: string;
}

/** Which of image (or video) and excerpt the phone card shows. */
export function mobileMediaOf(thumbnailUrl: string | null, excerpt: string, video: PostVideo | null = null): PostSummary["mobileMedia"] {
  if (thumbnailUrl !== null || video !== null) return "image";
  return excerpt === "" ? "none" : "excerpt";
}

// ---------------------------------------------------------------------------------------------
// Cursors: stable keysets, not offsets, so new posts arriving between pages do not shift them.
// New: (createdAt, id). Hot: (score, id) for a fixed asOf, so every page ranks with the same clock,
// plus the cap state (src/domain/feed/feed.ts `capPage`).

const newCursorSchema = z.object({ sort: z.literal("new"), createdAt: z.iso.datetime(), id: z.number().int() });
/** Ids carried by a Hot cursor (CapCursor): CAPS.maxDeferred waiting, CAPS.window − 1 recent. */
const idList = (max: number) => z.array(z.number().int()).max(max).default([]);
const hotCursorSchema = z.object({
  sort: z.literal("hot"),
  asOf: z.iso.datetime(),
  /** The keyset of the last ranked post consumed. */
  score: z.number().nonnegative(),
  id: z.number().int(),
  /** Cap state (`capPage`). Absent in cursors from before the caps: nothing waiting. */
  deferred: idList(CAPS.maxDeferred),
  recent: idList(CAPS.window - 1),
});
const cursorSchema = z.discriminatedUnion("sort", [newCursorSchema, hotCursorSchema]);

export type FeedCursor = z.infer<typeof cursorSchema>;

/** Longest cursor accepted: a Hot cursor carries up to CAPS.maxDeferred + CAPS.window ids. */
export const FEED_CURSOR_MAX_LENGTH = 2_048;

export function encodeCursor(cursor: z.input<typeof cursorSchema>): string {
  return toBase64Url(JSON.stringify(cursor));
}

/** The cursor for `sort`, or null for anything malformed or for another sort (= first page). */
export function decodeCursor(sort: PostSort, value: string | null | undefined): FeedCursor | null {
  if (!value || value.length > FEED_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success && parsed.data.sort === sort ? parsed.data : null;
  } catch {
    return null;
  }
}

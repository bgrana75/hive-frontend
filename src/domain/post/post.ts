import { z } from "zod";

import type { CommunityRef } from "@/domain/community/community";
import type { PayoutDisplay } from "@/domain/content/content";
import type { UserRef } from "@/domain/user/user";

/**
 * Posts (root Hive comments): the DTOs a feed receives, the feed sorts, the Hot score and the
 * feed cursors. Pure; runs on the server and in the browser. The DAL is `post.data.ts`.
 */

/** Feed sort orders, as they appear in the URL (`?sort=new`). The first is the default. */
export const POST_SORTS = ["hot", "new"] as const;
export type PostSort = (typeof POST_SORTS)[number];

export const isPostSort = (value: unknown): value is PostSort =>
  typeof value === "string" && (POST_SORTS as readonly string[]).includes(value);

/** A sort from an untrusted value (a search param); anything unknown is the default. */
export const parsePostSort = (value: unknown): PostSort => (isPostSort(value) ? value : POST_SORTS[0]);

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
  permlink: string;
  url: string;
  title: string;
  /** Plain text, already cut to EXCERPT_MAX_LENGTH; empty when the body is only images. */
  excerpt: string;
  /** Proxied first image (sized by the image loader), or null. */
  thumbnailUrl: string | null;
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
}

/** One page of a posts feed. */
export interface PostFeedPage {
  posts: PostSummary[];
  /** Opaque; pass back to get the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was computed at: the reference for payout state and time labels. */
  asOf: string;
}

/** Which of image and excerpt the phone card shows. */
export function mobileMediaOf(thumbnailUrl: string | null, excerpt: string): PostSummary["mobileMedia"] {
  if (thumbnailUrl !== null) return "image";
  return excerpt === "" ? "none" : "excerpt";
}

// ---------------------------------------------------------------------------------------------
// Hot: quality × freshness (RECOMMENDER.md §6–7) with the signals the mirror has today. Never
// payout, never votes. Likes and distinct human repliers both weigh +3, as in RECOMMENDER §2.

export const HOT_SCORE = {
  likeWeight: 3,
  replierWeight: 3,
  /** freshness = 0.5 ^ (age_hours / halfLifeHours) */
  halfLifeHours: 36,
} as const;

export interface HotInputs {
  /** Likes from accounts other than the author (LIKES_SPEC §7: self-likes are left out of ranking). */
  likes: number;
  /** Distinct repliers other than the author and known bots. */
  humanRepliers: number;
  createdAt: Date;
}

/**
 * quality × freshness. quality = 1 + ln(1 + 3·likes + 3·repliers): log-scaled, so the hundredth
 * reaction counts less than the first, and 1 for a post nobody has reacted to yet, so new posts
 * still order by age. freshness halves every 36 hours.
 */
export function hotScore({ likes, humanRepliers, createdAt }: HotInputs, asOf: Date): number {
  const engagement = HOT_SCORE.likeWeight * Math.max(0, likes) + HOT_SCORE.replierWeight * Math.max(0, humanRepliers);
  const quality = 1 + Math.log1p(engagement);
  const ageHours = Math.max(0, (asOf.getTime() - createdAt.getTime()) / 3_600_000);
  return quality * 0.5 ** (ageHours / HOT_SCORE.halfLifeHours);
}

export interface Ranked {
  id: number;
  score: number;
}

/** Hot order: highest score first, newer id first on ties. Deterministic for a given `asOf`. */
export function rankHot(candidates: readonly (HotInputs & { id: number })[], asOf: Date): Ranked[] {
  return candidates
    .map(({ id, ...inputs }) => ({ id, score: hotScore(inputs, asOf) }))
    .sort((a, b) => b.score - a.score || b.id - a.id);
}

/** The ranked items after a keyset position (score, id), in order. */
export const rankedAfter = (ranked: readonly Ranked[], after: Ranked | null): Ranked[] =>
  after === null ? [...ranked] : ranked.filter(({ score, id }) => score < after.score || (score === after.score && id < after.id));

// ---------------------------------------------------------------------------------------------
// Cursors: stable keysets, not offsets, so new posts arriving between pages do not shift them.
// New: (createdAt, id). Hot: (score, id) for a fixed asOf, so every page ranks with the same clock.

const newCursorSchema = z.object({ sort: z.literal("new"), createdAt: z.iso.datetime(), id: z.number().int() });
const hotCursorSchema = z.object({
  sort: z.literal("hot"),
  asOf: z.iso.datetime(),
  score: z.number().nonnegative(),
  id: z.number().int(),
});
const cursorSchema = z.discriminatedUnion("sort", [newCursorSchema, hotCursorSchema]);

export type FeedCursor = z.infer<typeof cursorSchema>;

const toBase64Url = (text: string) => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (text: string) => atob(text.replace(/-/g, "+").replace(/_/g, "/"));

export function encodeCursor(cursor: FeedCursor): string {
  return toBase64Url(JSON.stringify(cursor));
}

/** The cursor for `sort`, or null for anything malformed or for another sort (= first page). */
export function decodeCursor(sort: PostSort, value: string | null | undefined): FeedCursor | null {
  if (!value || value.length > 300) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success && parsed.data.sort === sort ? parsed.data : null;
  } catch {
    return null;
  }
}

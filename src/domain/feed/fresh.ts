import { z } from "zod";

import { communityOf, contentKey, topicOf } from "@/domain/content/content";
import { POST_SORTS, type FeedTab, type PostScope, type PostSummary } from "@/domain/post/post";
import type { SnapSummary } from "@/domain/snap/snap";

import { NEW_USERS_WINDOWS } from "./new-users";

/**
 * "Is there anything newer than what the reader sees?" — the lists whose first page can be read
 * again cheaply, and the rule that answers (docs/UI_DESIGN.md "Interactions", the "New posts" pill).
 * Pure: the server reads the list's first page with the existing readers (`fresh.data.ts`); the
 * browser compares it with what it shows (`newerCount`) and changes nothing until the reader presses.
 *
 * - posts: home, a community, a topic, Hot or New (the cached public first page);
 * - new-users: the New users tab's window (cached, public);
 * - snaps: the Snaps timeline under its filter, in the variant the reader sees (cached, public);
 * - following, for-you: per user (session, origin and a rate limit, like their Load more).
 */
const freshScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("community"), name: z.string().refine((name) => communityOf(name) === name) }),
  z.object({ kind: z.literal("topic"), tag: z.string().refine((tag) => topicOf(tag) === tag) }),
]);

export const freshListSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("posts"), sort: z.enum(POST_SORTS), scope: freshScopeSchema }),
  z.object({ kind: z.literal("new-users"), window: z.enum(NEW_USERS_WINDOWS) }),
  z.object({
    kind: z.literal("snaps"),
    app: z.string().max(40).optional(),
    community: z.string().max(40).optional(),
    hideAutomated: z.boolean(),
  }),
  z.object({ kind: z.literal("following") }),
  z.object({ kind: z.literal("for-you") }),
]);

export type FreshList = z.infer<typeof freshListSchema>;

/** One request: the list, and whether to send its whole first page (the reader pressed) or only its keys (the check). */
export const freshRequestSchema = z.object({ list: freshListSchema, page: z.boolean() });

/** A list item as the check sees it: its key in the list and its time. */
export interface FreshItem {
  key: string;
  at: string;
}

/** Per-user lists: read with the session, never from a shared cache, and rate limited. */
export const isPersonalFreshList = (list: FreshList): boolean => list.kind === "following" || list.kind === "for-you";

/**
 * How "newer" is told. Chronological lists (New, New users, Following, Snaps): what comes before the
 * reader's first item. Ranked lists (Hot, For you): posts made since the reader's list was read that
 * have reached its first page, so a re-ranking alone is never "new".
 */
export type FreshOrder = "chronological" | "ranked";

export const freshOrderOf = (list: FreshList): FreshOrder =>
  (list.kind === "posts" && list.sort === "hot") || list.kind === "for-you" ? "ranked" : "chronological";

/** The posts feed tab and scope that have a fresh check, or null (an author, Videos, a list with its own source). */
export function freshListOf(sort: FeedTab, scope: PostScope): FreshList | null {
  if (sort === "following") return { kind: "following" };
  if (sort === "for-you") return { kind: "for-you" };
  if (sort !== "hot" && sort !== "new") return null;
  if (scope.kind === "all" || scope.kind === "community" || scope.kind === "topic") return { kind: "posts", sort, scope };
  return null;
}

/** The ONE way a posts page becomes check items (keys as `PostFeed` keys its cards). */
export const postFreshItems = (posts: readonly PostSummary[]): FreshItem[] => posts.map((post) => ({ key: String(post.id), at: post.createdAt }));

/** The ONE way a snaps page becomes check items (keys as `SnapTimeline` keys its rows). */
export const snapFreshItems = (snaps: readonly SnapSummary[]): FreshItem[] =>
  snaps.map((snap) => ({ key: contentKey(snap.author.name, snap.permlink), at: snap.createdAt }));

/** What the reader's list holds: every key shown, its first item, and when its first page was read (ISO). */
export interface FreshKnown {
  keys: ReadonlySet<string>;
  first: string | null;
  asOf: string;
}

/** How many newer items the fresh first page has; `more`: there may be more than it shows (the reader's first item is not on it). */
export interface FreshCount {
  count: number;
  more: boolean;
}

export function newerCount(order: FreshOrder, known: FreshKnown, fresh: readonly FreshItem[]): FreshCount {
  if (order === "ranked") {
    const since = Date.parse(known.asOf);
    return { count: fresh.filter(({ key, at }) => !known.keys.has(key) && Date.parse(at) > since).length, more: false };
  }
  let count = 0;
  for (const { key } of fresh) {
    if (key === known.first) return { count, more: false };
    if (!known.keys.has(key)) count += 1;
  }
  // The reader's first item is not on the fresh page: everything new on it, and perhaps more.
  return { count, more: count > 0 && known.first !== null };
}

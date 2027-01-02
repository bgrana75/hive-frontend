import { z } from "zod";

import { communityOf, contentKey, contentTargetSchema } from "@/domain/content/content";
import type { ContentPreferences } from "@/domain/content/content-preference";
import { isAccountName } from "@/domain/content/hive-identifiers";

/**
 * The logged-in viewer's own state on a page, besides likes (which have their own endpoint and
 * store, LIKES_SPEC §6): their vote on each item, whether they follow the authors shown, whether
 * they joined the communities shown, whether they saved the posts shown (our database, not HafSQL),
 * whether they reblogged the posts shown. Public pages stay cached; the browser asks for this in ONE
 * batched request per page (`/api/viewer/state`). Pure; the DAL is `viewer.data.ts`.
 *
 * Source (measured 2026-12-22, see the task report and docs/HAFSQL_NOTES.md §2–§3): HafSQL at
 * request time, by unique indexes, bounded by the page (votes on 40 items 170–190 ms, follows of
 * 40 authors 185 ms, subscriptions 170 ms: one round trip each), cached briefly per viewer, with
 * the viewer's own pending actions from our database on top (hivemind trails the chain).
 * Each part degrades on its own: a part HafSQL could not answer is `null` ("unknown"), and the
 * buttons then act as if nothing was set (following and joining are idempotent on chain).
 */

/** Most items per request: a feed page or a thread page. */
export const MAX_VIEWER_VOTE_TARGETS = 200;
/** Most authors and communities per request (a page shows a few). */
export const MAX_VIEWER_ACCOUNTS = 40;
/**
 * Most authors per request whose "is muted" the viewer batch answers: a thread page or timeline
 * page names its authors (the client splits more into several requests). The answer is only the
 * intersection with the viewer's muted set (own mutes + followed mute lists, `mutedAccounts`), never
 * the set itself, which can hold thousands of accounts (two lists: ~1,900).
 */
export const MAX_VIEWER_MUTE_AUTHORS = 200;
/** A pending action no read has confirmed after this long is ignored (hivemind lags seconds, not minutes). */
export const PENDING_ACTION_TTL_MS = 10 * 60_000;

export const viewerStateRequestSchema = z.object({
  votes: z.array(contentTargetSchema).max(MAX_VIEWER_VOTE_TARGETS).default([]),
  follows: z.array(z.string().refine(isAccountName)).max(MAX_VIEWER_ACCOUNTS).default([]),
  communities: z.array(z.string().refine((name) => communityOf(name) !== null)).max(MAX_VIEWER_ACCOUNTS).default([]),
  /** Posts whose Save button is shown: whether the viewer saved them (our database, src/domain/bookmark). */
  saves: z.array(contentTargetSchema).max(MAX_VIEWER_VOTE_TARGETS).optional(),
  /** Posts whose menu offers "Not interested": whether the viewer marked them (our database, src/domain/not-interested). */
  notInterested: z.array(contentTargetSchema).max(MAX_VIEWER_VOTE_TARGETS).optional(),
  /** Posts whose Reblog control is shown: whether the viewer reblogged them (hivemind, src/domain/reblog). */
  reblogs: z.array(contentTargetSchema).max(MAX_VIEWER_VOTE_TARGETS).optional(),
  /** The unread notification count for the Alerts badge (src/domain/notification). */
  notifications: z.boolean().optional(),
  /** The viewer's content choices (src/domain/content/content-preference.ts). */
  preferences: z.boolean().optional(),
  /** Authors of the comments and snaps shown: which of them the viewer mutes (own or a followed mute list). */
  muted: z.array(z.string().refine(isAccountName)).max(MAX_VIEWER_MUTE_AUTHORS).optional(),
});
export type ViewerStateRequest = z.infer<typeof viewerStateRequestSchema>;

/** The viewer's vote on one item: chain weight (basis points, signed) and the rshares it cast. */
export interface ViewerVote {
  weight: number;
  rshares: number;
}

/**
 * The answer. Each part is keyed like the request (`contentKey(author, permlink)` for votes, the
 * account or community name otherwise) and is null when it could not be read. A vote entry is null
 * when the viewer has not voted (or removed their vote).
 */
export interface ViewerState {
  votes: Record<string, ViewerVote | null> | null;
  follows: Record<string, boolean> | null;
  communities: Record<string, boolean> | null;
  /** Keyed `contentKey(author, permlink)`; absent when not asked for. */
  saves?: Record<string, boolean> | null;
  /** Keyed `contentKey(author, permlink)`; absent when not asked for. */
  notInterested?: Record<string, boolean> | null;
  /**
   * Keyed `contentKey(author, permlink)`; absent when not asked for; null when unknown (HafSQL could
   * not answer: there is no bounded Hive API read of "did this account reblog these posts").
   */
  reblogs?: Record<string, boolean> | null;
  /** Unread notifications (capped), when asked for; null when not asked or not readable. */
  notifications?: number | null;
  /** The viewer's content choices, when asked for; null when not readable (the browser then uses the defaults). */
  preferences?: ContentPreferences | null;
  /** Keyed by account: whether the viewer mutes it; absent when not asked for; null when the follow graph is unreadable (nothing is hidden). */
  muted?: Record<string, boolean> | null;
}

/** What the viewer's pending actions are about. */
export const PENDING_KINDS = ["vote", "follow", "community", "reblog"] as const;
export type PendingKind = (typeof PENDING_KINDS)[number];
export const isPendingKind = (value: string): value is PendingKind => (PENDING_KINDS as readonly string[]).includes(value);

export interface PendingActionRecord {
  kind: PendingKind;
  target: string;
  value: number;
}

/** The pending action's target key for a vote. */
export const voteTargetKey = (author: string, permlink: string) => contentKey(author, permlink);

/**
 * Overlays the viewer's unexpired pending actions on what HafSQL said. A pending vote is shown
 * with the weight asked for (its rshares unknown until the chain has it: 0); weight 0 means the
 * vote was removed. A pending follow or join is 1 or 0.
 */
export function withPendingVotes(read: Record<string, ViewerVote | null>, pending: readonly PendingActionRecord[]): Record<string, ViewerVote | null> {
  const out = { ...read };
  for (const { kind, target: key, value } of pending) {
    if (kind !== "vote" || !(key in out)) continue;
    const known = out[key];
    if (known && known.weight === value) continue;
    out[key] = value === 0 ? null : { weight: value, rshares: 0 };
  }
  return out;
}

export function withPendingFlags(read: Record<string, boolean>, pending: readonly PendingActionRecord[], kind: Exclude<PendingKind, "vote">): Record<string, boolean> {
  const out = { ...read };
  for (const entry of pending) if (entry.kind === kind && entry.target in out) out[entry.target] = entry.value === 1;
  return out;
}

/** Most joined communities the "Your communities" lists read (newest joins first). */
export const MAX_JOINED_COMMUNITIES = 200;

/**
 * The viewer's joined communities with their pending joins added and pending leaves removed
 * (hivemind trails the chain), without duplicates.
 */
export function joinedWithPending(joined: readonly string[], pending: readonly PendingActionRecord[]): string[] {
  const names = new Set(joined);
  for (const { kind, target, value } of pending) {
    if (kind !== "community") continue;
    if (value === 1) names.add(target);
    else names.delete(target);
  }
  return [...names];
}

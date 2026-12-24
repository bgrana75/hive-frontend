import { isAccountName, isPermlink } from "@/domain/content/hive-identifiers";
import type { PayoutDisplay } from "@/domain/content/content";
import type { PostVideo } from "@/domain/post/post";
import type { UserRef } from "@/domain/user/user";

/**
 * Shorts: 3Speak's vertical videos (two minutes at most), shown one at a time in the Videos section
 * (`/videos/shorts`). Pure; runs on the server and in the browser. The DAL is `short.data.ts`
 * (public: candidates, cards, the logged-out feed, the report) and `short-feed.data.ts` (the per-user
 * feed); the ranking is src/domain/feed/shorts.ts.
 *
 * Which videos are shorts only 3Speak knows (a flag on its asset, not a Hive tag), so the candidates
 * come from its read API (src/server/threespeak), newest first. Everything shown and every ranking
 * signal comes from OUR mirror, joined by the short's Hive post: most shorts are replies in the snaps
 * containers (`peak.snaps`), which the mirror already holds as snaps, the rest root posts. A short
 * not (yet) in the mirror is left out: the public-content rules can only be checked there.
 *
 * A short has two identities (3Speak's integration guide, "gotchas"):
 * - the video ASSET, `owner/permlink`: what the player plays (`play.3speak.tv/embed?v=owner/permlink`);
 * - the Hive POST, `embed_url` = `@author/hivePermlink`: comments, votes, likes, follows, our mirror.
 * They are usually the same account, never the same permlink. Never mix them up.
 */

/** Which shorts are candidates: the last `windowDays`, read newest first in pages of `pageLimit`, at most `maxPages` (about 25 shorts a day, 2026-12-24). */
export const SHORT_CANDIDATES = { windowDays: 7, pageLimit: 100, maxPages: 3 } as const;

/** Shorts per page of the feed (each is a screen, so pages are small). */
export const SHORTS_PAGE_SIZE = 10;

/** The fields of a listed short that identify it, as the gateway returns them. */
export interface ListedShort {
  owner: string;
  permlink: string;
  embedUrl: string | null;
  createdAt: Date;
  thumbnailUrl: string | null;
  tags: readonly string[];
}

/** A short as a candidate key: its Hive post, its asset (for the player) and its still at the source. Plain data (cached). */
export interface ShortKey {
  /** The Hive post: our mirror's key. */
  author: string;
  permlink: string;
  /** The asset, `owner/permlink`: the 3Speak player's video id. */
  asset: string;
  /** The still 3Speak holds for it (not proxied yet), or null. */
  thumbnail: string | null;
}

/** The Hive post of a listed short: `embed_url` is `@author/hivePermlink`; null when it has none or it is malformed. */
export function hivePostOf(embedUrl: string | null): { author: string; permlink: string } | null {
  if (embedUrl === null) return null;
  const match = /^@([^/\s]+)\/([^/\s]+)$/.exec(embedUrl.trim());
  if (!match) return null;
  const [, author, permlink] = match;
  return isAccountName(author) && isPermlink(permlink) ? { author, permlink } : null;
}

const isNsfwTag = (tag: string) => tag.trim().replace(/^#/, "").toLowerCase() === "nsfw";

/**
 * A listed short as a candidate key, or null when it has no Hive post, its asset is malformed, or it
 * is tagged NSFW (we ask the API for none; this keeps it so if the API ever changes). The still is
 * kept only as an https URL.
 */
export function shortKeyOf(item: ListedShort): ShortKey | null {
  const post = hivePostOf(item.embedUrl);
  if (!post || !isAccountName(item.owner) || !isPermlink(item.permlink)) return null;
  if (item.tags.some(isNsfwTag)) return null;
  const thumbnail = item.thumbnailUrl !== null && /^https:\/\//i.test(item.thumbnailUrl) ? item.thumbnailUrl : null;
  return { ...post, asset: `${item.owner}/${item.permlink}`, thumbnail };
}

/** Listed shorts as keys, each Hive post once (the first listed: the newest), in the order given. */
export function shortKeysOf(items: readonly ListedShort[]): ShortKey[] {
  const seen = new Set<string>();
  const keys: ShortKey[] = [];
  for (const item of items) {
    const key = shortKeyOf(item);
    if (!key) continue;
    const id = `${key.author}/${key.permlink}`;
    if (seen.has(id)) continue;
    seen.add(id);
    keys.push(key);
  }
  return keys;
}

/** Whether a page of the newest-first listing still reaches into the window (its last short is newer than `since`): read the next page. */
export const reachesBefore = (items: readonly ListedShort[], since: Date): boolean => {
  const last = items.at(-1);
  return last !== undefined && last.createdAt.getTime() > since.getTime();
};

/** A short on screen. Every derived value is computed once, in the DAL mapper (`toShortVideo`). */
export interface ShortVideo {
  /** Our mirror's row id: stable, unique, the list key. */
  id: number;
  author: UserRef;
  /** The Hive post's permlink (not the asset's). */
  permlink: string;
  /** Its page on our site (a snap's or a post's): comments, the full text. */
  url: string;
  /** A snap (a reply in a snaps container) or a root post: posts can be reblogged. */
  kind: "post" | "snap";
  /** The post's title (posts only; shorts have none by 3Speak's convention, so usually ""). */
  title: string;
  /** Plain text of the body without the player's lines, cut short. */
  caption: string;
  /** The player: provider "3speak", id the asset. */
  video: PostVideo;
  /** The proxied still shown until the player loads, or null. */
  stillUrl: string | null;
  /** ISO 8601. */
  createdAt: string;
  replyCount: number;
  likeCount: number;
  payout: PayoutDisplay;
  /** Reblogs in our index (posts only). */
  reblogCount?: number;
}

/** One page of the Shorts feed. */
export interface ShortsPage {
  shorts: ShortVideo[];
  /** Opaque; pass back to get the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was ranked at: the reference for payout state and time labels. */
  asOf: string;
}

/**
 * What the Shorts view shows:
 * - `ok`: a page; `personal` when ranked for the logged-in reader; `degraded` when 3Speak could not
 *   be read and these are the last shorts read from it (they may be a little old);
 * - `unavailable`: 3Speak could not be read and nothing was read before.
 */
export type ShortsFeedResult = { status: "ok"; page: ShortsPage; personal: boolean; degraded: boolean } | { status: "unavailable" };

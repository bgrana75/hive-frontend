import { z } from "zod";

import { commentOperation, MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { routes } from "@/config/routes";
import type { Degradable } from "@/domain/source/source";
import { SNAP_COMPOSE_CONTAINER, SNAP_CONTAINER_CONFIG } from "@/config/snaps";
import { payoutDisplay, SNAP_CONTAINERS, withoutImages, type ContentVisibility, type PayoutDisplay } from "@/domain/content/content";
import { isCommunityName, isPermlink } from "@/domain/content/hive-identifiers";
import { isNewPermlink } from "@/domain/content/permlink";
import type { CommunityRef } from "@/domain/community/community";
import type { CommentFocus } from "@/domain/post/post";
import { toUserRef, type UserRef } from "@/domain/user/user";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";
import { threeSpeakVideoBlock, videoBody, videoInputSchema, withVideoOptions } from "@/domain/media/video-upload";
import type { CommentOperation, PostingOperation } from "@/lib/hive-operations";

/**
 * Snaps (X-like short posts): top-level replies to a microblog container post (`SNAP_CONTAINERS`,
 * docs/HAFSQL_NOTES.md §6). The DTOs the timeline and the snap page receive, the apps behind the
 * containers, the display rules (trailing hashtags), the composer's limit, the timeline cursor and
 * the `comment` operation of a new snap. Pure; runs on the server and in the browser. The DAL is
 * `snap.data.ts`; the mirror rows are the `content` table's kind SNAP (docs/INGEST.md).
 */

/** What the app behind a container is called on the "via" badge, and what its own front-end writes as tags. */
export interface SnapApp {
  /** The app's name as its users know it (a brand name, not translated). */
  name: string;
  /** `json_metadata.tags` its front-end writes on a snap, first; hashtags in the body follow. */
  tags: readonly string[];
}

/** The app behind each container, by container account (from SNAP_CONTAINER_CONFIG). */
export const SNAP_APPS: Readonly<Record<string, SnapApp>> = Object.fromEntries(
  SNAP_CONTAINER_CONFIG.map(({ account, app, tags }) => [account, { name: app, tags }]),
);

export const isSnapContainer = (account: string): boolean => SNAP_CONTAINERS.includes(account);

/**
 * Container posts that are auto-generated threads, by the start of their permlink: their snaps
 * are not shown in the timeline (docs/UI_DESIGN.md: "Auto-generated threads (e.g. Sportsbites
 * match threads) are grouped in the sidebar, not in the timeline"). Sportsbites opens one
 * `match-thread-<event id>` per game, filled by its own score bot.
 */
export const AUTO_THREADS: readonly { container: string; permlinkPrefix: string }[] = [
  { container: "sportsbites", permlinkPrefix: "match-thread-" },
];

/** Whether a snap's container post is an auto-generated thread (AUTO_THREADS). */
export function isAutoThread(container: string, containerPermlink: string): boolean {
  return AUTO_THREADS.some((rule) => rule.container === container && containerPermlink.startsWith(rule.permlinkPrefix));
}

/** Where a snap was written: its container and the app's name, for the "via" badge. */
export interface SnapSource {
  container: string;
  /** The app's name (SNAP_APPS), or the container account when we do not know the app. */
  app: string;
}

/** The ONE place a container becomes a SnapSource. */
export const snapSourceOf = (container: string): SnapSource => ({ container, app: SNAP_APPS[container]?.name ?? container });

/**
 * Whether a snap names the app it was written in ("via Waves"): not for the container our own
 * composer writes to (SNAP_COMPOSE_CONTAINER), the default most snaps here come from; every other
 * app (Waves, Threads, Sportsbites …) still says so.
 */
export const showsSnapSource = (source: Pick<SnapSource, "container">): boolean => source.container !== SNAP_COMPOSE_CONTAINER;

/** A snap in the timeline. Every derived value is computed once, in the DAL mapper. */
export interface SnapSummary {
  /** Our mirror's row id (HafSQL's comment id for a snap read from the chain): the list key. */
  id: number;
  author: UserRef;
  permlink: string;
  url: string;
  source: SnapSource;
  /** ISO 8601. */
  createdAt: string;
  /** The body (trailing hashtags stripped) as sanitised HTML, from the one content renderer. */
  bodyHtml: string;
  /** Direct replies (a snap's thread root is its container, docs/INGEST.md §2). */
  replyCount: number;
  likeCount: number;
  payout: PayoutDisplay;
}

/** A snap on its own page: the timeline's fields plus what only the page needs. */
export interface SnapDetail extends SnapSummary {
  /** Shown normally, or collapsed behind a notice (muted, grey author, NSFW …). */
  visibility: ContentVisibility;
  /** ISO 8601, when the author edited it after publishing; null otherwise. */
  editedAt: string | null;
  /** Plain text of the body, cut short: the page's description for link previews. */
  excerpt: string;
  /** ISO time the detail was computed at: the reference for payout state and time labels. */
  asOf: string;
}

/** What a snap's permalink shows: the snap, and the reply in focus when the URL is a reply's in its thread. */
export interface SnapPage {
  snap: SnapDetail;
  focus: CommentFocus | null;
}

/** One page of the timeline, newest first. */
export interface SnapTimelinePage extends Degradable {
  snaps: SnapSummary[];
  /** Opaque; pass back to get the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was computed at: the reference for payout state and time labels. */
  asOf: string;
}

/** Where a new snap goes: the container account and its newest container post. */
export interface SnapComposeTarget {
  container: string;
  permlink: string;
  source: SnapSource;
}

/** Snaps per timeline page. */
export const SNAP_PAGE_SIZE = 20;

// ---------------------------------------------------------------------------------------------
// Timeline filters

/**
 * What the timeline is narrowed to: one container (its account), one community, both, or neither.
 * In the URL as `?app=<slug>&community=<hive-NNN>` (`snapFilterParams`, `routes.snaps`).
 *
 * A snap's community is the community name its `json_metadata.tags` carry (`content.snap_community`,
 * `taggedCommunityOf`): the marker PeakD Snaps, Snapie, HiveSnaps, MyCommunity and Sportsbites
 * write (a `hive-NNN` tag, usually first). Ecency Waves and InLeo Threads write none, so a
 * community filter shows only snaps from the apps that mark one (docs/INGEST.md, measured shares).
 */
export interface SnapFilter {
  container: string | null;
  community: string | null;
}

export const NO_SNAP_FILTER: SnapFilter = { container: null, community: null };

/** A container's filter slug, or null for an account that is not a container. */
export const snapContainerSlug = (account: string): string | null =>
  SNAP_CONTAINER_CONFIG.find((config) => config.account === account)?.slug ?? null;

/** The filter from untrusted URL values; anything unknown or malformed is dropped (= no filter on it). */
export function parseSnapFilter({ app, community }: { app?: unknown; community?: unknown }): SnapFilter {
  const container = typeof app === "string" ? (SNAP_CONTAINER_CONFIG.find((config) => config.slug === app)?.account ?? null) : null;
  const name = typeof community === "string" ? community.trim().toLowerCase() : "";
  return { container, community: isCommunityName(name) ? name : null };
}

/** The URL values of a filter (`routes.snaps` turns them into the query string). */
export function snapFilterParams(filter: SnapFilter): { app?: string; community?: string } {
  const app = filter.container ? snapContainerSlug(filter.container) : null;
  return { ...(app ? { app } : {}), ...(filter.community ? { community: filter.community } : {}) };
}

/** The ONE place a filter becomes a timeline URL. */
export const snapTimelineUrl = (filter: SnapFilter): string => routes.snaps(snapFilterParams(filter));

/**
 * Whether a snap in `container`, naming `community` (or none), belongs in the timeline narrowed by
 * `filter`: the same rule `snapFilterSql` applies to the mirror, for snaps the mirror does not hold
 * yet (the viewer's own new ones).
 */
export const snapMatchesFilter = (snap: { container: string; community: string | null }, filter: SnapFilter): boolean =>
  (filter.container === null || filter.container === snap.container) && (filter.community === null || filter.community === snap.community);

/** Whether the timeline is narrowed at all. */
export const isSnapFiltered = (filter: SnapFilter): boolean => filter.container !== null || filter.community !== null;

/** A community that has snaps in the mirror: the community filter's suggestions. */
export interface SnapCommunity {
  community: CommunityRef;
  /** Public snaps naming it in the mirror's window (RETENTION_DAYS). */
  snaps: number;
}

// ---------------------------------------------------------------------------------------------
// Display

/** A hashtag, the marker included, as the content renderer links them (`scanMentionsAndTags`). */
const HASHTAG = String.raw`#\p{L}[\p{L}\p{N}_-]*`;
/** Hashtags on lines of their own at the end of the body. */
const TRAILING_TAG_LINES = new RegExp(String.raw`(?:\n[ \t]*(?:${HASHTAG}[ \t,]*)+)+\s*$`, "u");
/** Two or more hashtags ending the last line ("Good morning #hive #life"). */
const TRAILING_TAG_RUN = new RegExp(String.raw`(?:[ \t]+${HASHTAG}){2,}[ \t]*$`, "u");

/**
 * The body as the timeline and the snap page show it: trailing runs of hashtags removed
 * (docs/UI_DESIGN.md, Snaps). A run counts when it fills the last lines, or when two or more
 * hashtags end the last line; a single hashtag after text stays ("I love #hive"). A body that is
 * nothing but hashtags is kept whole. The tags stay in the chain data and the metadata.
 */
export function displayedSnapBody(body: string): string {
  const trimmed = body.replace(/\s+$/, "");
  const stripped = trimmed.replace(TRAILING_TAG_LINES, "").replace(TRAILING_TAG_RUN, "").replace(/\s+$/, "");
  return stripped.trim() === "" ? body : stripped;
}

// ---------------------------------------------------------------------------------------------
// Writing

/**
 * The composer's limit, in characters (docs/UI_DESIGN.md: "Composer limit of 280 characters is
 * provisional"). Pictures do not count (`snapLength`). Checked on both signing routes.
 */
export const SNAP_MAX_LENGTH = 280;

/** Characters a snap counts against SNAP_MAX_LENGTH: the text without its pictures, in code points. */
export function snapLength(body: string): number {
  return Array.from(withoutImages(body).trim()).length;
}

/**
 * A new snap from outside (an action input): the container account and its post the snap
 * replies to, the permlink the browser generated (`replyPermlink`), and the text. `video` (optional)
 * is a 3Speak Short: the text is then its caption (it may be empty) and the builder puts the
 * player's line in front.
 */
export const snapInputSchema = z
  .object({
    container: z.string().refine(isSnapContainer),
    containerPermlink: z.string().refine(isPermlink),
    permlink: z.string().refine(isNewPermlink),
    /** The community the snap names (a `hive-NNN` tag first in its metadata, as other apps write it), or none. */
    community: z.string().refine(isCommunityName).nullable().optional(),
    body: z.string().refine((value) => snapLength(value) <= SNAP_MAX_LENGTH && utf8Length(value) <= MAX_COMMENT_BODY_BYTES, "too-long"),
    video: videoInputSchema.nullable().optional(),
  })
  .refine(({ body, video }) => video != null || body.trim() !== "", { path: ["body"], message: "empty" });
export type SnapInput = z.infer<typeof snapInputSchema>;

/**
 * The `comment` operation of a new snap: a reply to the container post, with the `json_metadata`
 * the container's own app writes (its tags first, then the body's hashtags, mentions, links and
 * images, as every comment of this app: `commentMetadata`), so the snap shows there too. A chosen
 * community leads the tags (`["hive-NNN", "snaps", …hashtags]`, as MyCommunity and PeakD write it):
 * the marker `taggedCommunityOf` reads, here and in other front-ends.
 */
export function snapOperation(author: string, input: SnapInput, app: string): CommentOperation {
  const video = input.video ?? null;
  return commentOperation(
    author,
    {
      parentAuthor: input.container,
      parentPermlink: input.containerPermlink,
      permlink: input.permlink,
      title: "",
      body: video ? videoBody(author, video.asset, input.body) : input.body,
      tags: SNAP_APPS[input.container]?.tags ?? [],
      community: input.community ?? null,
      // A Short has no title (3Speak's convention).
      video: video ? threeSpeakVideoBlock(author, video, "") : null,
    },
    app,
  );
}

/** A snap's operations: its comment, plus the reward split when it carries a 3Speak Short. */
export function snapOperations(author: string, input: SnapInput, app: string): PostingOperation[] {
  return withVideoOptions(snapOperation(author, input, app), input.video, true);
}

/**
 * The viewer's own new snap as the timeline shows it before the mirror has it: the same DTO, built
 * in the browser from what was sent. `bodyHtml` is the composer's rendered preview ("" until it
 * arrives); the id is negative so it never meets a mirror id.
 */
export function pendingSnapSummary(
  { author, permlink, container, bodyHtml }: { author: string; permlink: string; container: string; bodyHtml: string },
  now: Date,
): SnapSummary {
  return {
    id: -now.getTime(),
    author: toUserRef(author),
    permlink,
    url: routes.snap(author, permlink),
    source: snapSourceOf(container),
    createdAt: now.toISOString(),
    bodyHtml,
    replyCount: 0,
    likeCount: 0,
    payout: payoutDisplay({ createdAt: now, pendingPayoutHbd: BigInt(0), payoutHbd: BigInt(0) }, now),
  };
}

// ---------------------------------------------------------------------------------------------
// Cursor: a keyset on (createdAt, id), newest first, so snaps arriving between pages do not shift it.

const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.number().int() });
export type SnapCursor = z.infer<typeof cursorSchema>;

/** Longest cursor accepted. */
export const SNAP_CURSOR_MAX_LENGTH = 200;

export const encodeSnapCursor = (cursor: SnapCursor): string => toBase64Url(JSON.stringify(cursor));

/** The cursor, or null for anything malformed (= the first page). */
export function decodeSnapCursor(value: string | null | undefined): SnapCursor | null {
  if (!value || value.length > SNAP_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

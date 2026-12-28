import { z } from "zod";

import { routes } from "@/config/routes";
import { excerptOf, formatPayout, SNAP_CONTAINERS } from "@/domain/content/content";
import { toUserRef, type UserRef } from "@/domain/user/user";
import { formatAmountWithSymbol, memoOf, type Amount } from "@/domain/wallet/wallet";

/**
 * Notifications ("Alerts"): what happened to the logged-in user's account, newest first. Pure; the
 * DAL is `notification.data.ts`. Sources (decided 2026-12-22, docs/HAFSQL_NOTES.md §7):
 * - hivemind's own notification cache, read from HafSQL per user at request time and cached briefly
 *   per account: replies, mentions, follows, reblogs, votes;
 * - HafSQL's transfer and delegation tables, by the recipient's index: wallet;
 * - our own like index: likes (always from our database, never from HafSQL).
 * Read state and settings are private and off-chain (`notification_state`).
 *
 * Hive votes are money, not interest: they are their own kind, quiet by default (not in "All" or
 * the unread count until turned on), only above `VOTE_MIN_USD`, grouped per post, and never shown
 * together with likes.
 */

/** Every kind of notification, in the order the settings list them. */
export const NOTIFICATION_KINDS = ["reply", "mention", "like", "follow", "reblog", "vote", "transfer", "delegation"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Where a kind comes from. A source that cannot be read degrades the page, never fails it. */
export type NotificationSource = "social" | "likes" | "wallet";

export const SOURCE_OF: Readonly<Record<NotificationKind, NotificationSource>> = {
  reply: "social",
  mention: "social",
  follow: "social",
  reblog: "social",
  vote: "social",
  like: "likes",
  transfer: "wallet",
  delegation: "wallet",
};

/**
 * hivemind's notification types (hive_notification_cache.type_id), checked against real rows
 * 2026-12-22: 12 reply to a post, 13 reply to a comment, 14 reblog, 15 follow, 16 mention, 17 vote
 * (payload "($0.19)"). Community types (2 role, 4 label, 9 flag …) are not shown.
 */
export const HIVEMIND_TYPES: Readonly<Partial<Record<NotificationKind, readonly number[]>>> = {
  reply: [12, 13],
  reblog: [14],
  follow: [15],
  mention: [16],
  vote: [17],
};

/** The list's filter tabs (`?filter=`); "all" has the bare URL. */
export const NOTIFICATION_FILTERS = ["all", "replies", "mentions", "likes", "follows", "votes", "wallet"] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

const FILTER_KINDS: Readonly<Record<Exclude<NotificationFilter, "all">, readonly NotificationKind[]>> = {
  replies: ["reply"],
  mentions: ["mention"],
  likes: ["like"],
  follows: ["follow"],
  votes: ["vote"],
  wallet: ["transfer", "delegation"],
};

export const isNotificationFilter = (value: unknown): value is NotificationFilter =>
  typeof value === "string" && (NOTIFICATION_FILTERS as readonly string[]).includes(value);

/** The filter for a `?filter=` value: unknown or missing is "all". */
export const parseNotificationFilter = (value: unknown): NotificationFilter => (isNotificationFilter(value) ? value : "all");

/** The on/off settings: one per kind, except wallet (transfers and delegations together). */
export const NOTIFICATION_SETTING_KEYS = ["reply", "mention", "like", "follow", "reblog", "vote", "wallet"] as const;
export type NotificationSettingKey = (typeof NOTIFICATION_SETTING_KEYS)[number];
/**
 * The settings: one switch per kind (`NOTIFICATION_SETTING_KEYS`), and `autoRead`, whether opening the
 * notifications marks them read (off: only "Mark all as read" moves the read marker).
 */
export type NotificationSettings = Record<NotificationSettingKey, boolean> & { autoRead: boolean };

/**
 * Defaults: everything on except Hive votes (financial noise; the Votes tab still lists them), and
 * opening the page marks it read (the behaviour before the setting existed).
 */
export const NOTIFICATION_DEFAULTS: Readonly<NotificationSettings> = {
  autoRead: true,
  reply: true,
  mention: true,
  like: true,
  follow: true,
  reblog: true,
  vote: false,
  wallet: true,
};

export const notificationSettingsSchema = z.object({
  ...(Object.fromEntries(NOTIFICATION_SETTING_KEYS.map((key) => [key, z.boolean()])) as Record<NotificationSettingKey, z.ZodBoolean>),
  // Optional for a page loaded before the choice existed: it keeps the default.
  autoRead: z.boolean().default(true),
});

/** Stored settings (any JSON) over the defaults: unknown keys and wrong types are ignored. */
export function settingsOf(stored: unknown): NotificationSettings {
  const settings = { ...NOTIFICATION_DEFAULTS };
  if (typeof stored !== "object" || stored === null) return settings;
  for (const key of [...NOTIFICATION_SETTING_KEYS, "autoRead"] as const) {
    const value = (stored as Record<string, unknown>)[key];
    if (typeof value === "boolean") settings[key] = value;
  }
  return settings;
}

const settingOf = (kind: NotificationKind): NotificationSettingKey => (kind === "transfer" || kind === "delegation" ? "wallet" : kind);

/**
 * The kinds a filter lists. A filter tab always lists its kind (the user asked for it); "All", the
 * unread count and the badge list only the kinds switched on.
 */
export function kindsOf(filter: NotificationFilter, settings: NotificationSettings): NotificationKind[] {
  if (filter !== "all") return [...FILTER_KINDS[filter]];
  return NOTIFICATION_KINDS.filter((kind) => settings[settingOf(kind)]);
}

/**
 * Whether a kind leaves out actors in `automated_account`: replies, mentions, likes, follows and
 * reblogs from bots are noise; a vote or a transfer from a bot is money and stays.
 */
export const HIDE_AUTOMATED_ACTORS: Readonly<Record<NotificationKind, boolean>> = {
  reply: true,
  mention: true,
  like: true,
  follow: true,
  reblog: true,
  vote: false,
  transfer: false,
  delegation: false,
};

/** Votes worth less than this (USD, hivemind's own estimate) are left out. */
export const VOTE_MIN_USD = 0.02;
/** Transfers below this (HIVE or HBD) are left out: 0.001 transfers carry memo spam and phishing links. */
export const TRANSFER_MIN_AMOUNT = 0.01;
/** hivemind's notification score filter, as `bridge.account_notifications` applies it (low-reputation senders). */
export const HIVEMIND_MIN_SCORE = 25;
/** hivemind keeps about 90 days; likes and wallet use the same window. */
export const NOTIFICATION_WINDOW_DAYS = 90;
/** Events read per source per page; the page is their merge. */
export const NOTIFICATION_PAGE_SIZE = 30;
/** Characters of a reply, mention, memo or target shown under the sentence. */
export const NOTIFICATION_EXCERPT_LENGTH = 140;
/** Actors a grouped row shows by name and avatar ("@a, @b and 5 others"). */
export const MAX_NAMED_ACTORS = 2;
export const MAX_ACTOR_AVATARS = 3;
/** The badge stops counting here and shows "99+". */
export const UNREAD_COUNT_CAP = 99;

/** The cache tag of an account's HafSQL notification reads. */
export const notificationsTag = (account: string) => `notifications:${account}`;

/** What a piece of content is to the reader. */
export type ContentRefKind = "post" | "snap" | "comment";

/** A post (depth 0), a snap (a reply to a microblog container), or another comment. */
export function contentRefKind(depth: number, parentAuthor: string | null): ContentRefKind {
  if (depth === 0) return "post";
  if (depth === 1 && parentAuthor !== null && SNAP_CONTAINERS.includes(parentAuthor)) return "snap";
  return "comment";
}

/** A post's title when it has one, else a short plain-text excerpt of the body. */
export function contentExcerpt(title: string | null, body: string | null): string {
  const heading = title?.trim();
  if (heading) return heading;
  return body ? excerptOf(body, NOTIFICATION_EXCERPT_LENGTH) : "";
}

/** One piece of content an event points at: the user's own (target) or someone's reply or mention (source). */
export interface ContentRef {
  author: string;
  permlink: string;
  kind: ContentRefKind;
  excerpt: string;
}

/**
 * One event as the DAL reads it, before filtering and grouping. Serialisable (it crosses the
 * cache). `id` is unique across sources; `createdAt` is ISO (the merge and cursor key).
 */
export interface NotificationEvent {
  id: string;
  kind: NotificationKind;
  actor: string;
  createdAt: string;
  /** The user's own content it is about (reply, like, vote, reblog). */
  target: ContentRef | null;
  /** The content that caused it (the reply, the post with the mention). */
  source: ContentRef | null;
  /** Votes: hivemind's estimate in milli-HBD. */
  milliHbd?: number;
  /** Transfers (HIVE, HBD) and delegations (HP): exact amounts, written by the component. */
  amount?: Amount;
  /** Transfers: the memo; null when empty. Encrypted memos are never sent. */
  memo?: string | null;
  memoEncrypted?: boolean;
}

/** A vote notification's payload ("($0.19)") in milli-HBD; 0 when it cannot be read. */
export function votePayloadMilliHbd(payload: string | null): number {
  const digits = (payload ?? "").replace(/[^0-9.]/g, "");
  const value = Number.parseFloat(digits);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : 0;
}

/**
 * A transfer memo for a notification row: classified by the wallet's ONE rule (`memoOf`: encrypted
 * memos are flagged, never shown), then whitespace folded and long ones cut.
 */
export function notificationMemo(memo: string | null): { memo: string | null; memoEncrypted: boolean } {
  const classified = memoOf(memo);
  if (classified.kind === "encrypted") return { memo: null, memoEncrypted: true };
  if (classified.kind === "none") return { memo: null, memoEncrypted: false };
  const chars = Array.from(classified.text.replace(/\s+/g, " "));
  return { memo: chars.length > NOTIFICATION_EXCERPT_LENGTH ? `${chars.slice(0, NOTIFICATION_EXCERPT_LENGTH).join("")}…` : chars.join(""), memoEncrypted: false };
}

/** One source's read for a page: its events newest first (rows it filtered itself left out). */
export interface SourceRead {
  events: NotificationEvent[];
  /** It returned more than a page of rows: older events remain. */
  hasMore: boolean;
  /** The time of the oldest row it read, kept or not (ISO); null when it read none. */
  oldest: string | null;
}

/**
 * Merges the sources' reads into one page, newest first, and the cursor for the next. The page
 * ends at the latest time any source can vouch for: the `pageSize`-th event, or later when a
 * source that has more stopped earlier (its unread events could be newer than the others'). The
 * next page asks every source for events strictly older than that time. Events sharing exactly the
 * boundary time in a source that was cut are skipped: rare (same second), accepted.
 */
export function mergePage(reads: readonly SourceRead[], pageSize = NOTIFICATION_PAGE_SIZE): { events: NotificationEvent[]; nextCursor: string | null } {
  const all = reads.flatMap((read) => read.events).sort((a, b) => (a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : b.createdAt.localeCompare(a.createdAt)));
  const cut = reads.flatMap((read) => (read.hasMore && read.oldest ? [read.oldest] : []));
  if (all.length > pageSize) cut.push(all[pageSize - 1].createdAt);
  if (cut.length === 0) return { events: all, nextCursor: null };
  const boundary = cut.reduce((latest, time) => (time > latest ? time : latest));
  return { events: all.filter((event) => event.createdAt >= boundary), nextCursor: boundary };
}

/** A cursor is the ISO time the next page reads before. */
export function parseNotificationCursor(cursor: unknown): string | null {
  if (typeof cursor !== "string" || cursor.length > 40) return null;
  const time = new Date(cursor);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

/** Who to leave out: accounts the user mutes, and automated accounts for the kinds that hide them. */
export interface NotificationFilters {
  muted: ReadonlySet<string>;
  automated: ReadonlySet<string>;
}

export function keepEvent(event: NotificationEvent, { muted, automated }: NotificationFilters): boolean {
  if (muted.has(event.actor)) return false;
  return !(HIDE_AUTOMATED_ACTORS[event.kind] && automated.has(event.actor));
}

/** One row of the list: an event, or several of one kind on the same target. */
export interface NotificationItem {
  key: string;
  kind: NotificationKind;
  /** Newest first, at most MAX_ACTOR_AVATARS. */
  actors: UserRef[];
  /** Distinct accounts in the group. */
  actorCount: number;
  /** The newest event's time (ISO): the row's time and unread test. */
  createdAt: string;
  /** Where the whole row leads. */
  url: string;
  /** The user's own content it is about, shown as a quiet excerpt. */
  target: { kind: ContentRefKind; excerpt: string } | null;
  /** The reply or mention text. */
  excerpt: string | null;
  /** What the reply or mention was written in (a mention "in a snap"). */
  sourceKind: ContentRefKind | null;
  /** Votes (the group's total), transfers, delegations. */
  amount: NotificationAmount | null;
  memo: string | null;
  memoEncrypted: boolean;
}

/** Kinds that group per target: many likes, votes or reblogs on one post are one row. */
const GROUPED: ReadonlySet<NotificationKind> = new Set(["like", "vote", "reblog"]);

export interface GroupingDeps {
  toUserRef: (name: string) => UserRef;
  url: {
    content: (author: string, permlink: string) => string;
    user: (name: string) => string;
    /** The viewer's own wallet, at the history of that kind (a transfer or a delegation they received). */
    wallet: (kind: "transfer" | "delegation") => string;
  };
}

/**
 * A row's value: a vote's payout or an exact wallet amount. Data only, so a cached page serves every
 * language; the component writes it with `formatNotificationAmount` (docs/I18N.md §3).
 */
export type NotificationAmount = { kind: "payout"; milliHbd: number } | { kind: "asset"; amount: Amount };

/** "$0.25" for a vote, "1,000.000 HP" for a delegation, in `locale`. */
export function formatNotificationAmount(value: NotificationAmount, locale: string): string {
  return value.kind === "payout" ? formatPayout(BigInt(value.milliHbd), locale) : formatAmountWithSymbol(value.amount, locale);
}

/**
 * Builds the rows of a page from its events (newest first): likes, votes and reblogs on the same
 * target become one row at the place of the newest, with its distinct actors and, for votes, the
 * total value. Replies, mentions, follows and wallet events stay one row each.
 */
export function groupNotifications(events: readonly NotificationEvent[], deps: GroupingDeps): NotificationItem[] {
  const groups = new Map<string, NotificationEvent[]>();
  const order: string[] = [];
  for (const event of events) {
    const key = GROUPED.has(event.kind) && event.target ? `${event.kind}:${event.target.author}/${event.target.permlink}` : `${event.kind}:${event.id}`;
    const group = groups.get(key);
    if (group) group.push(event);
    else {
      groups.set(key, [event]);
      order.push(key);
    }
  }
  return order.map((key) => toItem(key, groups.get(key) ?? [], deps));
}

function toItem(key: string, group: readonly NotificationEvent[], deps: GroupingDeps): NotificationItem {
  const [newest] = group;
  const names = [...new Set(group.map((event) => event.actor))];
  const target = newest.target ? { kind: newest.target.kind, excerpt: newest.target.excerpt } : null;
  const totalMilliHbd = group.reduce((sum, event) => sum + (event.milliHbd ?? 0), 0);
  return {
    key,
    kind: newest.kind,
    actors: names.slice(0, MAX_ACTOR_AVATARS).map(deps.toUserRef),
    actorCount: names.length,
    createdAt: newest.createdAt,
    url: itemUrl(newest, deps),
    target,
    excerpt: newest.source && (newest.kind === "reply" || newest.kind === "mention") ? newest.source.excerpt || null : null,
    sourceKind: newest.source?.kind ?? null,
    amount: newest.kind === "vote" ? { kind: "payout", milliHbd: totalMilliHbd } : newest.amount ? { kind: "asset", amount: newest.amount } : null,
    memo: newest.memo ?? null,
    memoEncrypted: newest.memoEncrypted ?? false,
  };
}

/** Wallet notifications lead to the viewer's own wallet, filtered to that kind of history. */
const WALLET_HISTORY_OF = { transfer: "transfers", delegation: "delegations" } as const;

/** The real grouping dependencies for `viewer`'s notifications (the page and the /dev/ui demo). */
export function notificationGrouping(viewer: string): GroupingDeps {
  return {
    toUserRef,
    url: { content: routes.post, user: routes.user, wallet: (kind) => routes.userWallet(viewer, WALLET_HISTORY_OF[kind]) },
  };
}

/**
 * The row's link: the reply or mention in its thread, the user's post for likes, votes and
 * reblogs, the viewer's own wallet history for transfers and delegations, the follower's profile
 * otherwise.
 */
function itemUrl(event: NotificationEvent, { url }: GroupingDeps): string {
  if (event.kind === "transfer" || event.kind === "delegation") return url.wallet(event.kind);
  const content = event.kind === "reply" || event.kind === "mention" ? event.source : event.target;
  return content ? url.content(content.author, content.permlink) : url.user(event.actor);
}

/** Whether a row is new to the user: newer than their read marker (everything, before the first read). */
export const isUnread = (createdAt: string, lastReadAt: string | null) => lastReadAt === null || createdAt > lastReadAt;

/** Unread rows, capped for the badge. */
export function unreadCount(items: readonly Pick<NotificationItem, "createdAt">[], lastReadAt: string | null): number {
  return Math.min(items.filter((item) => isUnread(item.createdAt, lastReadAt)).length, UNREAD_COUNT_CAP);
}

/** One page of the list as the page and its Load more receive it. */
export interface NotificationPage {
  items: NotificationItem[];
  nextCursor: string | null;
  /** The user's read marker when the page was read; rows newer than it are unread. */
  lastReadAt: string | null;
  /** The user's choice: opening the notifications marks them read (`NotificationSettings.autoRead`). */
  autoRead: boolean;
  /** Sources that could not be read (HafSQL down): the page shows what it has and says so. */
  unavailable: NotificationSource[];
  /** "Now" for the relative times (RelativeTime's reference). */
  asOf: string;
}

/** What the page shows. */
export type NotificationPageResult = { status: "not-logged-in" } | { status: "ok"; page: NotificationPage };

/** A mark-as-read time: the given one (never in the future), or now. */
/**
 * Where opening a list moves the read marker, or null to leave it: only with the "mark read when I
 * open them" choice on, only on All (a filter tab shows a part), and only up to the newest row shown
 * (a newer one stays unread), when that row is still unread.
 */
export function autoReadUpTo(filter: NotificationFilter, autoRead: boolean, newest: string | undefined, lastReadAt: string | null): string | null {
  if (!autoRead || filter !== "all" || !newest || !isUnread(newest, lastReadAt)) return null;
  return newest;
}

/**
 * Whether "Mark all as read" can still do something: something shown is unread, and opening the list
 * did not just mark it (All with the choice on: the dots stay so the reader sees what is new, but the
 * marker already moved and the badge is clear). On a filter tab it marks every kind, so it stays.
 */
export function offersMarkAllRead(filter: NotificationFilter, autoRead: boolean, anyUnread: boolean): boolean {
  return anyUnread && !(autoRead && filter === "all");
}

export function readMarker(upTo: string | null | undefined, now: Date): Date {
  const parsed = parseNotificationCursor(upTo);
  if (!parsed) return now;
  const time = new Date(parsed);
  return time > now ? now : time;
}

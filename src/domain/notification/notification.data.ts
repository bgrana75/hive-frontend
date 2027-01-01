import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { decimalTextToUnits, vestsToHp, type VestingRatio } from "@/domain/asset/asset";
import { automatedAccounts } from "@/domain/comment/comment.data";
import { SHARED_MUTE_LISTS } from "@/domain/content/content";
import { HIVEMIND_POST_COLUMNS, moderationOfFacts, type HivemindPostFacts } from "@/domain/content/moderation.data";
import { mutedAccounts } from "@/domain/feed/following";
import { readFollowGraph } from "@/domain/feed/following.data";
import { getSession } from "@/domain/session/session.data";
import { amountOf, LIQUID_PRECISION, VESTS_PRECISION } from "@/domain/wallet/wallet";
import { REFUSED, refusable, unlessRefused, type Refused } from "@/domain/source/source.data";
import { getVestingRatio } from "@/domain/wallet/wallet.data";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";
import { createLogger } from "@/server/logger";
import { expectedRefusal } from "@/server/refusal";

import {
  contentExcerpt,
  contentRefKind,
  groupNotifications,
  HIVEMIND_MIN_SCORE,
  HIVEMIND_TYPES,
  keepEvent,
  kindsOf,
  mergePage,
  notificationGrouping,
  notificationMemo,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_WINDOW_DAYS,
  notificationsTag,
  readMarker,
  settingsOf,
  SOURCE_OF,
  TRANSFER_MIN_AMOUNT,
  unreadCount,
  VOTE_MIN_USD,
  votePayloadMilliHbd,
  type NotificationEvent,
  type NotificationFilter,
  type NotificationKind,
  type NotificationPage,
  type NotificationPageResult,
  type NotificationSettings,
  type NotificationSource,
  type SourceRead,
} from "./notification";

/**
 * The notifications DAL (see notification.ts for the rules and sources).
 *
 * - Social and wallet events: HafSQL at request time, one indexed query each per page, cached per
 *   account for a minute (`notificationsTag`). Measured 2026-12-22 from a dev machine (three round
 *   trips of ~170 ms each included): social 0.85–0.9 s warm (4–16 ms execution, ~150 ms planning),
 *   wallet 0.5–1.2 s (3–35 ms execution); docs/HAFSQL_NOTES.md §7. Both run in parallel.
 * - Likes: our own `like` index, uncached (one indexed query, well under 1 ms on the database).
 * - Mutes come from the Following feed's cached follow graph; automated accounts from our table.
 * - A source that fails is listed in `unavailable` and the page shows the rest; only when every
 *   source it needs fails does the page throw (its error boundary shows the error state).
 * - Read state and settings: `notification_state`, read per request (uncached, by primary key).
 */

const log = createLogger("notification");

/** One attempt with a short timeout: a slow node degrades the list (likes and a notice), not the page. */
const READ_OPTIONS = { timeoutMs: 5_000, maxAttempts: 1 } as const;
/** Per account and page; new notifications appear within about a minute. */
const NOTIFICATION_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 300 } as const;
/** Characters of a body read for an excerpt (an excerpt is 140; markdown and links take room). */
const BODY_PREFIX = 500;

// ---------------------------------------------------------------------------------------------
// Social: hivemind's notification cache (replies, mentions, follows, reblogs, votes)

/**
 * hive_notification_cache by its (dst, score) index for the account, at most 90 days of rows, the
 * page picked in a MATERIALIZED CTE; then the event's post (reply / mention: author, permlink,
 * parent author, moderation facts, body prefix) and the user's own post it is about (reply, reblog,
 * vote), all by primary keys. Vote values below the threshold are dropped in SQL.
 */
const SOCIAL_SQL = `
WITH page AS MATERIALIZED (
  SELECT n.id, n.type_id, n.created_at, n.src, n.post_id, n.dst_post_id, n.payload
  FROM hivemind_app.hive_notification_cache n
  WHERE n.dst = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
    AND n.type_id = ANY($2::int[]) AND n.score >= $3
    AND ($4::timestamptz IS NULL OR n.created_at < ($4::timestamptz AT TIME ZONE 'utc'))
    AND (n.type_id <> 17 OR COALESCE(NULLIF(regexp_replace(n.payload, '[^0-9.]', '', 'g'), '')::numeric, 0) >= $5)
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT $6
)
SELECT p.id::text AS id, p.type_id, p.created_at, p.payload,
  av.name AS actor, av.is_grayed,
  EXISTS (SELECT 1 FROM hivemind_app.muted m
          WHERE m.following = av.id
            AND m.follower IN (SELECT id FROM hivemind_app.hive_accounts WHERE name = ANY($7))) AS listed,
  pa.name AS post_author, ppd.permlink AS post_permlink, hp.depth AS post_depth, hp.counter_deleted AS post_deleted,
  ${HIVEMIND_POST_COLUMNS},
  ppa.name AS post_parent_author, pdata.title AS post_title, left(pdata.body, ${BODY_PREFIX}) AS post_body,
  ta.name AS target_author, tpd.permlink AS target_permlink, tp.depth AS target_depth, tpa.name AS target_parent_author,
  tdata.title AS target_title, left(tdata.body, ${BODY_PREFIX}) AS target_body
FROM page p
LEFT JOIN hivemind_app.hive_accounts_view av ON av.id = p.src
LEFT JOIN hivemind_app.hive_posts hp ON hp.id = p.post_id AND p.type_id IN (12, 13, 16)
LEFT JOIN hivemind_app.hive_accounts pa ON pa.id = hp.author_id
LEFT JOIN hivemind_app.hive_permlink_data ppd ON ppd.id = hp.permlink_id
LEFT JOIN hivemind_app.hive_roles hr ON hr.account_id = hp.author_id AND hr.community_id = hp.community_id
LEFT JOIN hivemind_app.hive_posts pp ON pp.id = hp.parent_id
LEFT JOIN hivemind_app.hive_accounts ppa ON ppa.id = pp.author_id
LEFT JOIN hivemind_app.hive_post_data pdata ON pdata.id = hp.id
LEFT JOIN hivemind_app.hive_posts tp
  ON tp.id = CASE WHEN p.type_id IN (12, 13) THEN p.dst_post_id WHEN p.type_id IN (14, 17) THEN p.post_id END
LEFT JOIN hivemind_app.hive_accounts ta ON ta.id = tp.author_id
LEFT JOIN hivemind_app.hive_permlink_data tpd ON tpd.id = tp.permlink_id
LEFT JOIN hivemind_app.hive_posts tpp ON tpp.id = tp.parent_id
LEFT JOIN hivemind_app.hive_accounts tpa ON tpa.id = tpp.author_id
LEFT JOIN hivemind_app.hive_post_data tdata ON tdata.id = tp.id
ORDER BY p.created_at DESC, p.id DESC`;

interface SocialRow extends HivemindPostFacts {
  id: string;
  type_id: number;
  created_at: Date;
  payload: string | null;
  actor: string | null;
  is_grayed: boolean | null;
  listed: boolean | null;
  post_author: string | null;
  post_permlink: string | null;
  post_depth: number | null;
  post_deleted: number | null;
  post_parent_author: string | null;
  post_title: string | null;
  post_body: string | null;
  target_author: string | null;
  target_permlink: string | null;
  target_depth: number | null;
  target_parent_author: string | null;
  target_title: string | null;
  target_body: string | null;
}

const KIND_OF_TYPE = new Map<number, NotificationKind>(
  Object.entries(HIVEMIND_TYPES).flatMap(([kind, types]) => (types ?? []).map((type) => [type, kind as NotificationKind] as const)),
);

/** The ONE mapper from a hivemind notification row; null for rows not to show (deleted, moderated, unknown). */
function toSocialEvent(row: SocialRow): NotificationEvent | null {
  const kind = KIND_OF_TYPE.get(row.type_id);
  if (!kind || !row.actor) return null;
  let source: NotificationEvent["source"] = null;
  if (kind === "reply" || kind === "mention") {
    if (!row.post_author || !row.post_permlink || row.post_deleted !== 0) return null;
    // Muted, hidden, grey or listed content is left out, as the rest of the app hides it.
    if (moderationOfFacts(row, { is_grayed: row.is_grayed, listed: row.listed }) !== 0) return null;
    const depth = row.post_depth ?? 1;
    source = {
      author: row.post_author,
      permlink: row.post_permlink,
      kind: contentRefKind(depth, row.post_parent_author),
      excerpt: contentExcerpt(depth === 0 ? row.post_title : null, row.post_body),
    };
  }
  let target: NotificationEvent["target"] = null;
  if (row.target_author && row.target_permlink) {
    const depth = row.target_depth ?? 0;
    target = {
      author: row.target_author,
      permlink: row.target_permlink,
      kind: contentRefKind(depth, row.target_parent_author),
      excerpt: contentExcerpt(depth === 0 ? row.target_title : null, row.target_body),
    };
  }
  if ((kind === "reply" || kind === "reblog" || kind === "vote") && !target) return null;
  return {
    id: `hm:${row.id}`,
    kind,
    actor: row.actor,
    createdAt: row.created_at.toISOString(),
    target,
    source,
    ...(kind === "vote" ? { milliHbd: votePayloadMilliHbd(row.payload) } : {}),
  };
}

async function readSocial(account: string, types: readonly number[], before: string | null): Promise<SourceRead | Refused> {
  "use cache";
  cacheLife(NOTIFICATION_CACHE_LIFE);
  cacheTag(notificationsTag(account));
  return refusable("notification.social", () => readSocialNow(account, types, before), REFUSED);
}

async function readSocialNow(account: string, types: readonly number[], before: string | null): Promise<SourceRead> {
  const rows = await hafsql.query<SocialRow>(
    SOCIAL_SQL,
    [account, [...types], HIVEMIND_MIN_SCORE, before, VOTE_MIN_USD, NOTIFICATION_PAGE_SIZE + 1, SHARED_MUTE_LISTS],
    READ_OPTIONS,
  );
  return {
    events: rows.flatMap((row) => toSocialEvent(row) ?? []),
    hasMore: rows.length > NOTIFICATION_PAGE_SIZE,
    oldest: rows.length > 0 ? rows[rows.length - 1].created_at.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Wallet: incoming transfers and delegations

/**
 * Transfers by the (to_account, id) index and delegations by the delegatee index, each bounded to
 * the window by operation id (`id_from_timestamp`) and, on later pages, below the cursor's id.
 * `id_from_timestamp` returns null for a time after the head block, so the first page has no upper
 * bound. The upper bound rounds DOWN (the first id of the cursor's block): rounding up returns an id
 * inside that block, so operations at exactly the cursor's time would be read twice (checked
 * 2026-12-22).
 *
 * Why this is not the wallet's query (src/domain/wallet/wallet.data.ts): notifications merge
 * several sources on ONE time cursor and want only incoming transfers above a minimum and new
 * delegations from others, within a window; the wallet history pages ALL of an account's financial
 * operations by its own operation sequence number, and its delegation list is the current state
 * (`hafsql.delegations`), not events. What both share is the row side: amounts are read exactly
 * (`decimalTextToUnits`), VESTS become HP with the one exact conversion at the chain's share
 * price (`vestsToHp`, `getVestingRatio`), amounts are shown by the wallet's `amountOf`, and memos
 * are classified by the wallet's `memoOf` (through `notificationMemo`).
 */
const WALLET_SQL = `
WITH lo AS MATERIALIZED (SELECT hafsql.id_from_timestamp((now() AT TIME ZONE 'utc') - make_interval(days => $2), true) AS id),
hi AS MATERIALIZED (
  SELECT CASE WHEN $3::timestamptz IS NULL THEN NULL ELSE hafsql.id_from_timestamp($3::timestamptz AT TIME ZONE 'utc', false) END AS id)
(SELECT 'transfer' AS kind, t.id::text AS id, t.from_account AS actor, t.amount::text AS amount, t.symbol,
        left(t.memo, 400) AS memo, hafsql.get_timestamp(t.id) AS created_at
 FROM hafsql.operation_transfer_table t
 WHERE t.to_account = $1 AND t.from_account <> $1 AND t.amount >= $4
   AND t.id > (SELECT id FROM lo) AND t.id < COALESCE((SELECT id FROM hi), 9223372036854775807)
 ORDER BY t.id DESC LIMIT $5)
UNION ALL
(SELECT 'delegation', d.id::text, d.delegator, d.vesting_shares::text, 'VESTS', NULL, hafsql.get_timestamp(d.id)
 FROM hafsql.operation_delegate_vesting_shares_table d
 WHERE d.delegatee = $1 AND d.delegator <> $1 AND d.vesting_shares > 0
   AND d.id > (SELECT id FROM lo) AND d.id < COALESCE((SELECT id FROM hi), 9223372036854775807)
 ORDER BY d.id DESC LIMIT $5)`;

interface WalletRow {
  kind: "transfer" | "delegation";
  id: string;
  actor: string;
  amount: string;
  symbol: string;
  memo: string | null;
  created_at: Date;
}

/** The ONE mapper from a wallet row: exact amounts (never through a float), shown as the wallet shows them. */
export function toWalletEvent(row: WalletRow, ratio: VestingRatio): NotificationEvent {
  const base = { id: `${row.kind}:${row.id}`, kind: row.kind, actor: row.actor, createdAt: row.created_at.toISOString(), target: null, source: null };
  if (row.kind === "delegation") {
    const hp = vestsToHp(decimalTextToUnits(row.amount, VESTS_PRECISION), ratio);
    return { ...base, amount: amountOf(hp, "HP") };
  }
  const symbol = row.symbol === "HBD" ? "HBD" : "HIVE";
  return { ...base, amount: amountOf(decimalTextToUnits(row.amount, LIQUID_PRECISION), symbol), ...notificationMemo(row.memo) };
}

async function readWallet(account: string, before: string | null): Promise<SourceRead[] | Refused> {
  "use cache";
  cacheLife(NOTIFICATION_CACHE_LIFE);
  cacheTag(notificationsTag(account));
  return refusable("notification.wallet", () => readWalletNow(account, before), REFUSED);
}

async function readWalletNow(account: string, before: string | null): Promise<SourceRead[]> {
  const [rows, ratio] = await Promise.all([
    hafsql.query<WalletRow>(WALLET_SQL, [account, NOTIFICATION_WINDOW_DAYS, before, TRANSFER_MIN_AMOUNT, NOTIFICATION_PAGE_SIZE + 1], READ_OPTIONS),
    getVestingRatio(),
  ]);
  return (["transfer", "delegation"] as const).map((kind) => {
    const part = rows.filter((row) => row.kind === kind);
    return {
      events: part.map((row) => toWalletEvent(row, ratio)),
      hasMore: part.length > NOTIFICATION_PAGE_SIZE,
      oldest: part.length > 0 ? part[part.length - 1].created_at.toISOString() : null,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Likes: our own index

interface LikeRow {
  account: string;
  author: string;
  permlink: string;
  liked_at: Date;
  kind: "POST" | "SNAP" | null;
  title: string | null;
  excerpt: string | null;
}

/**
 * Likes on the user's content by others (self-likes left out), newest first, by `like`'s
 * (author, permlink) index; the target's kind and excerpt from the mirror when it has it (posts and
 * snaps; a liked comment shows no excerpt). Deleted targets are left out.
 */
async function readLikes(account: string, before: string | null): Promise<SourceRead> {
  const since = new Date(Date.now() - NOTIFICATION_WINDOW_DAYS * 86_400_000);
  const rows = await getDb().$queryRaw<LikeRow[]>`
    SELECT l.account, l.author, l.permlink, l.liked_at, c.kind::text AS kind, c.title, c.excerpt
    FROM "like" l
    LEFT JOIN content c ON c.author = l.author AND c.permlink = l.permlink
    WHERE l.author = ${account} AND l.account <> ${account} AND l.liked_at > ${since}
      ${before ? Prisma.sql`AND l.liked_at < ${new Date(before)}` : Prisma.empty}
      AND (c.deleted IS NULL OR NOT c.deleted)
    ORDER BY l.liked_at DESC
    LIMIT ${NOTIFICATION_PAGE_SIZE + 1}`;
  return {
    events: rows.map((row) => ({
      id: `like:${row.account}/${row.author}/${row.permlink}`,
      kind: "like" as const,
      actor: row.account,
      createdAt: row.liked_at.toISOString(),
      target: {
        author: row.author,
        permlink: row.permlink,
        kind: row.kind === "POST" ? ("post" as const) : row.kind === "SNAP" ? ("snap" as const) : ("comment" as const),
        excerpt: contentExcerpt(row.title, row.excerpt),
      },
      source: null,
    })),
    hasMore: rows.length > NOTIFICATION_PAGE_SIZE,
    oldest: rows.length > 0 ? rows[rows.length - 1].liked_at.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Read state and settings

export interface NotificationState {
  lastReadAt: string | null;
  settings: NotificationSettings;
}

/** The user's read marker and settings; defaults when there is no row or the table cannot be read. */
export async function getNotificationState(account: string): Promise<NotificationState> {
  try {
    const row = await getDb().notificationState.findUnique({ where: { account }, select: { lastReadAt: true, settings: true } });
    return { lastReadAt: row?.lastReadAt?.toISOString() ?? null, settings: settingsOf(row?.settings) };
  } catch (error) {
    log.info(`state unavailable: ${error instanceof Error ? error.name : "unknown"}`);
    return { lastReadAt: null, settings: settingsOf(null) };
  }
}

/** Moves the read marker forward to `upTo` (never back, never past now). */
export async function markRead(account: string, upTo: string | null): Promise<void> {
  const marker = readMarker(upTo, new Date());
  await getDb().$executeRaw`
    INSERT INTO notification_state (account, last_read_at, updated_at) VALUES (${account}, ${marker}, now())
    ON CONFLICT (account) DO UPDATE
      SET last_read_at = GREATEST(COALESCE(notification_state.last_read_at, ${marker}), ${marker}), updated_at = now()`;
}

export async function saveNotificationSettings(account: string, settings: NotificationSettings): Promise<void> {
  await getDb().notificationState.upsert({
    where: { account },
    create: { account, settings },
    update: { settings },
  });
}

// ---------------------------------------------------------------------------------------------
// Pages


async function settled<T>(source: NotificationSource, read: () => Promise<T>): Promise<{ source: NotificationSource; value: T | null }> {
  try {
    return { source, value: await read() };
  } catch (error) {
    // An expected refusal is summarised by the refusal log; anything else is written here.
    if (expectedRefusal(error) === null) log.info(`${source} unavailable: ${error instanceof Error ? error.name : "unknown"}`);
    return { source, value: null };
  }
}

/**
 * One page of `account`'s notifications for a filter, after `cursor`. Reads only the sources the
 * filter's kinds need, in parallel; leaves out events from muted accounts and, per kind, from
 * automated ones; groups. Throws only when every needed source failed.
 */
export async function readNotificationPage(
  account: string,
  filter: NotificationFilter,
  cursor: string | null,
  state: NotificationState,
): Promise<NotificationPage> {
  const kinds = new Set(kindsOf(filter, state.settings));
  const sources = new Set([...kinds].map((kind) => SOURCE_OF[kind]));
  const types = [...kinds].flatMap((kind) => HIVEMIND_TYPES[kind] ?? []).sort((a, b) => a - b);
  const [social, wallet, likes, graph] = await Promise.all([
    sources.has("social") ? settled("social", async () => unlessRefused("notification.social", await readSocial(account, types, cursor))) : null,
    sources.has("wallet") ? settled("wallet", async () => unlessRefused("notification.wallet", await readWallet(account, cursor))) : null,
    sources.has("likes") ? settled("likes", () => readLikes(account, cursor)) : null,
    readFollowGraph(account).catch(() => null),
  ]);
  const results = [social, wallet, likes].filter((result) => result !== null);
  const unavailable = results.filter((result) => result.value === null).map((result) => result.source);
  if (results.length > 0 && unavailable.length === results.length) throw new Error("notifications unavailable");
  const reads: SourceRead[] = [social?.value ?? [], wallet?.value ?? [], likes?.value ?? []].flat();
  const { events, nextCursor } = mergePage(reads.map((read) => ({ ...read, events: read.events.filter((event) => kinds.has(event.kind)) })));
  const actors = [...new Set(events.map((event) => event.actor))];
  const automated = await automatedAccounts(actors).catch(() => new Set<string>());
  const filters = { muted: graph ? mutedAccounts(graph) : new Set<string>(), automated };
  return {
    items: groupNotifications(
      events.filter((event) => keepEvent(event, filters)),
      notificationGrouping(account),
    ),
    nextCursor,
    lastReadAt: state.lastReadAt,
    autoRead: state.settings.autoRead,
    unavailable,
    asOf: new Date().toISOString(),
  };
}

/** The logged-in user's notifications page (the page and its Load more), or `not-logged-in`. */
export async function getNotificationPage(filter: NotificationFilter, cursor: string | null): Promise<NotificationPageResult> {
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const state = await getNotificationState(session.account);
  return { status: "ok", page: await readNotificationPage(session.account, filter, cursor, state) };
}

/**
 * Unread rows for the badge (viewer state): the first page of "All" (the kinds switched on) newer
 * than the read marker, capped. Shares the page's cached reads.
 */
export async function getUnreadNotificationCount(account: string): Promise<number> {
  const state = await getNotificationState(account);
  const page = await readNotificationPage(account, "all", null, state);
  return unreadCount(page.items, state.lastReadAt);
}

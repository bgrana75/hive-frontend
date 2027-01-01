import "server-only";

import type { QueryResultRow } from "pg";

import { humanReplyStats } from "@/domain/comment/comment.data";
import { crossPostOf, type CrossPostOrigin } from "@/domain/cross-post/cross-post";
import { SERIES, TEMPLATE } from "@/domain/feed/feed";
import {
  bulkUpdate,
  bulkUpsert,
  commentsBackfillStart,
  commitPage,
  finishRun,
  inTransaction,
  meteredHafsql,
  pauseBetweenPages,
  readStreamState,
  reanchorIfRenumbered,
  type BulkWrite,
  type MeteredQuery,
  type Tx,
} from "@/domain/ingest/ingest.data";
import {
  emptyQueryStats,
  recordCalls,
  REFRESH_WINDOW_HOURS,
  RETENTION_DAYS,
  type QueryStats,
  type StreamResult,
} from "@/domain/ingest/ingest";
import { CHAIN_REFRESH_NEWEST, CHAIN_REFRESH_ROTATING } from "@/domain/ingest/ingest-source";
import { nullWhenRefused, shareRecentRead } from "@/domain/source/source.data";
import { chunks } from "@/lib/chunks";
import { getDb } from "@/server/db";
import { hafsql, hafsqlOutageOf, readWithFallback, type ReadSource } from "@/server/hafsql";

import { detectLanguage } from "./language";
import {
  BRIDGE_MAX_KEYS,
  bridgeEditedAt,
  bridgeModerationFacts,
  bridgePayout,
  bridgeRoot,
  bridgeSourceId,
  bridgeTags,
  readBridgePosts,
  BRIDGE_RANKED_MAX,
  readBridgeRankedPosts,
  type BridgePost,
} from "./bridge.data";
import {
  authorStandingColumns,
  HIVEMIND_POST_COLUMNS,
  hivemindPostJoins,
  moderationOfFacts,
  type AuthorStandingFacts,
  type HivemindPostFacts,
} from "./moderation.data";
import {
  appOf,
  bodyFingerprint,
  bodyImages,
  communityOf,
  contentImages,
  contentKey,
  contentKindOf,
  excerptOf,
  leadVideoOf,
  normaliseTags,
  taggedCommunityOf,
  SHARED_MUTE_LISTS,
  SNAP_CONTAINERS,
  titleFingerprint,
  toMilliHbd,
  wordCount,
  type ChainAfter,
  type ContentKind,
} from "./content";

/**
 * The content mirror: root posts and snaps copied from HafSQL into our `content` table
 * (docs/INGEST.md). Reads `hafsql.comments_table`, the table behind the `hafsql.comments` view:
 * it has every column we need, and skips the view's per-row lateral join (about 8 times faster
 * for the reply aggregate, measured 2026-12-19).
 */

/** Rows per content page. Bodies average a few kB, so a page is about 1 MB. */
const CONTENT_PAGE_SIZE = 200;
/** Keys per lookup in the refresh pass (no bodies). */
const REFRESH_BATCH_SIZE = 1_000;
/** Keys per body re-read for edited content. */
const EDIT_BATCH_SIZE = 100;
const HAFSQL_TIMEOUT_MS = 30_000;

/** A row of hafsql.comments_table with the columns the mirror reads. */
interface HafsqlContentRow {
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

const CONTENT_COLUMNS = `c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.title,
  c.body, c.category, c.tags, c.metadata, c.created, c.last_edited, c.deleted,
  c.pending_payout_value, c.payout`;

/**
 * Root posts (except the containers' own posts) and snaps. `$containers` is the parameter holding
 * SNAP_CONTAINERS. The same rule as `isMirroredComment` (content.ts); change both together.
 */
export const isMirrored = (containers: string) =>
  `((c.parent_author = '' AND c.author <> ALL(${containers})) OR c.parent_author = ANY(${containers}))`;

interface ContentKeys {
  author: string;
  permlink: string;
}

/** Rows of hafsql.comments_table for the given (author, permlink) keys, via its unique index. */
function selectByKeys<Row extends QueryResultRow>(
  query: MeteredQuery,
  columns: string,
  keys: readonly ContentKeys[],
): Promise<Row[]> {
  return query<Row>(
    `SELECT ${columns}
     FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
     JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink`,
    [keys.map(({ author }) => author), keys.map(({ permlink }) => permlink)],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
}

/**
 * When each existing Hive comment (post, snap or reply) among `keys` was created, keyed with
 * `contentKey`. Missing keys do not exist on chain. Used to validate like targets.
 */
export async function commentCreatedAt(
  query: MeteredQuery,
  keys: readonly ContentKeys[],
): Promise<Map<string, Date>> {
  const created = new Map<string, Date>();
  for (const batch of chunks(keys, REFRESH_BATCH_SIZE)) {
    const rows = await selectByKeys<{ author: string; permlink: string; created: Date }>(
      query,
      "c.author, c.permlink, c.created",
      batch,
    );
    for (const row of rows) created.set(contentKey(row.author, row.permlink), row.created);
  }
  return created;
}

/**
 * What the mirror says of one post or snap by key, by the unique index: `live`, `deleted`, or null
 * when it does not hold it (a reply, older than RETENTION_DAYS, or newer than the last pass). For
 * the proxy's existence check (src/domain/existence); pages read their full rows instead.
 */
export async function mirroredContentState(author: string, permlink: string): Promise<"live" | "deleted" | null> {
  const row = await getDb().content.findUnique({ where: { author_permlink: { author, permlink } }, select: { deleted: true } });
  return row ? (row.deleted ? "deleted" : "live") : null;
}

/**
 * Hides a post or snap its own author just deleted (after a successful `delete_comment` broadcast),
 * so feeds stop showing it before the next refresh pass, which re-reads the flag from HafSQL for
 * REFRESH_WINDOW_HOURS (longer than the chain allows a delete). Only the author's own row, by the
 * unique key. The kind of the mirrored row, or null when the mirror does not hold it (a reply).
 */
export async function markOwnContentDeleted(author: string, permlink: string): Promise<ContentKind | null> {
  const where = { author_permlink: { author, permlink } };
  const row = await getDb().content.findUnique({ where, select: { kind: true, deleted: true } });
  if (!row) return null;
  if (!row.deleted) await getDb().content.update({ where, data: { deleted: true } });
  return row.kind;
}

/** Whether the mirror holds any post or snap by `author` (an account that surely exists), by the author index. */
export async function isMirroredAuthor(author: string): Promise<boolean> {
  return (await getDb().content.findFirst({ where: { author }, select: { id: true } })) !== null;
}

/**
 * `commentCreatedAt` without HafSQL, for the chain source: the mirror's own rows first, then
 * bridge.get_post for the rest (`calls` counts them). Missing keys do not exist on chain.
 */
export async function chainCommentCreatedAt(keys: readonly ContentKeys[], calls: QueryStats): Promise<Map<string, Date>> {
  const created = new Map<string, Date>();
  if (keys.length === 0) return created;
  const mirrored = await getDb().content.findMany({
    where: { OR: keys.map(({ author, permlink }) => ({ author, permlink })) },
    select: { author: true, permlink: true, createdAt: true },
  });
  for (const row of mirrored) created.set(contentKey(row.author, row.permlink), row.createdAt);
  const rest = keys.filter(({ author, permlink }) => !created.has(contentKey(author, permlink)));
  for (const [key, post] of await readBridgePostsMetered(rest, calls)) created.set(key, post.created);
  return created;
}

/** When the newest mirrored post or snap was created; null for an empty mirror. Where the chain source takes over. */
export async function newestMirroredAt(): Promise<Date | null> {
  const { _max } = await getDb().content.aggregate({ _max: { createdAt: true } });
  return _max.createdAt;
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
const withoutNul = (text: string | null) => (text ?? "").replaceAll("\u0000", "");

/** What `content.title_fingerprint` holds for a title: its fingerprint, or "" when it has none. */
const storedTitleFingerprint = (title: string) => titleFingerprint(title) ?? "";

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

const CONTENT_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  touch: "updated_at",
  columns: [
    { name: "kind", type: "content_kind" },
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "source_id", type: "integer" },
    { name: "parent_author", type: "text" },
    { name: "parent_permlink", type: "text" },
    { name: "title", type: "text" },
    { name: "body", type: "text" },
    { name: "excerpt", type: "text" },
    { name: "category", type: "text" },
    { name: "community", type: "text" },
    { name: "tags", type: "text[]" },
    { name: "snap_community", type: "text" },
    { name: "language", type: "text" },
    { name: "app", type: "text" },
    { name: "app_name", type: "text" },
    { name: "images", type: "text[]" },
    { name: "video_embed", type: "text" },
    { name: "cross_post_author", type: "text" },
    { name: "cross_post_permlink", type: "text" },
    { name: "image_count", type: "integer" },
    { name: "word_count", type: "integer" },
    { name: "body_fingerprint", type: "text" },
    { name: "title_fingerprint", type: "text" },
    { name: "created_at", type: "timestamptz" },
    { name: "edited_at", type: "timestamptz" },
    { name: "deleted", type: "boolean" },
    { name: "pending_payout_hbd", type: "bigint" },
    { name: "payout_hbd", type: "bigint" },
  ],
};

const toContentColumns = (record: ContentRecord) => ({
  kind: record.kind,
  author: record.author,
  permlink: record.permlink,
  source_id: record.sourceId,
  parent_author: record.parentAuthor,
  parent_permlink: record.parentPermlink,
  title: record.title,
  body: record.body,
  excerpt: record.excerpt,
  category: record.category,
  community: record.community,
  tags: record.tags,
  snap_community: record.snapCommunity,
  language: record.language,
  app: record.app,
  app_name: record.appName,
  images: record.images,
  video_embed: record.videoEmbed,
  cross_post_author: record.crossPost?.author ?? null,
  cross_post_permlink: record.crossPost?.permlink ?? null,
  image_count: record.imageCount,
  word_count: record.wordCount,
  body_fingerprint: record.bodyFingerprint,
  title_fingerprint: record.titleFingerprint,
  created_at: record.createdAt,
  edited_at: record.editedAt,
  deleted: record.deleted,
  pending_payout_hbd: record.pendingPayoutHbd,
  payout_hbd: record.payoutHbd,
});

/**
 * Writes one post or snap read from the chain (`chainContentByKey`) into the mirror now, with the
 * ingest's own write. For content its author just published or edited here, so their page and the
 * feeds have it before the next pass (src/domain/post/post-publish.data.ts). Chain data only.
 */
export async function mirrorChainRecord(record: ContentRecord): Promise<void> {
  await inTransaction((tx) => bulkUpsert(tx, CONTENT_WRITE, [toContentColumns(record)]));
}

const mapRows = (rows: readonly HafsqlContentRow[]) =>
  rows.map(toContentRecord).filter((record) => record !== null);

/**
 * New posts and snaps, in HafSQL id order from the stored cursor. Each page and its cursor are
 * written in one transaction. The first run starts BACKFILL_DAYS back. Edits and deletions of
 * content already mirrored are picked up by `refreshContent`.
 */
export async function ingestContent(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("content");

  let stored = state.cursor;
  let cursor = stored ?? (await commentsBackfillStart(query));
  let read = 0;
  let written = 0;
  let pages = 0;
  const renumbering: Record<string, number> = {};
  for (;;) {
    const rows = await query<HafsqlContentRow>(
      `SELECT ${CONTENT_COLUMNS} FROM hafsql.comments_table c
       WHERE c.id > $1 AND NOT c.deleted AND ${isMirrored("$2::text[]")}
       ORDER BY c.id LIMIT $3`,
      [cursor, SNAP_CONTAINERS, CONTENT_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    if (rows.length === 0 && pages === 0 && stored !== null && renumbering.renumberedFrom === undefined) {
      // Nothing new at all: make sure the table's ids were not renumbered under the cursor.
      const fix = await reanchorIfRenumbered(query, stored, () => contentRowCreatedAt(Number(stored)));
      if (fix) {
        await commitPage("content", stored, fix.cursor, async () => 0);
        Object.assign(renumbering, { renumberedFrom: Number(stored), tableMaxId: fix.maxId, reanchoredTo: Number(fix.cursor) });
        stored = fix.cursor;
        cursor = fix.cursor;
        continue;
      }
    }
    const next = rows.length > 0 ? String(rows[rows.length - 1].id) : cursor;
    if (next !== stored) {
      const records = mapRows(rows);
      written += await commitPage("content", stored, next, (tx) =>
        bulkUpsert(tx, CONTENT_WRITE, records.map(toContentColumns)),
      );
      stored = next;
    }
    cursor = next;
    read += rows.length;
    pages += 1;
    if (rows.length < CONTENT_PAGE_SIZE) break;
    await pauseBetweenPages();
  }

  const durationMs = Math.round(performance.now() - started);
  await finishRun("content", { completed: true, count: written, durationMs });
  return { stream: "content", read, written, details: { pages, ...renumbering }, hafsql: stats };
}

/**
 * When the mirrored row with HafSQL id `sourceId` (a stream's last row) was created; without it,
 * the newest mirrored item. Where a stream restarts after comments_table's ids were renumbered.
 */
async function contentRowCreatedAt(sourceId: number): Promise<Date | null> {
  const row = await getDb().content.findFirst({ where: { sourceId }, select: { createdAt: true } });
  return row?.createdAt ?? (await newestMirroredAt());
}

/** A mirrored item's current state on chain, with hivemind's moderation facts. */
interface HafsqlStateRow extends HivemindPostFacts {
  /** comments_table's id now (ids are renumbered when the node rebuilds the table). */
  id: number;
  author: string;
  permlink: string;
  last_edited: Date | null;
  deleted: boolean;
  pending_payout_value: string | null;
  payout: string | null;
}

/**
 * Current state of the given items: comments_table by its unique (author, permlink) index, and
 * hivemind's post flags and the author's community role through hivemind's unique indexes
 * (hive_accounts.name, hive_permlink_data.permlink, hive_posts (author_id, permlink_id,
 * counter_deleted), hive_roles (community_id, account_id)). About 0.65 s per 1,000 keys
 * (2026-12-20). The one query shape behind `refreshContent` and `moderateNewContent`.
 */
function selectState(query: MeteredQuery, keys: readonly ContentKeys[]): Promise<HafsqlStateRow[]> {
  return query<HafsqlStateRow>(
    `SELECT c.id, c.author, c.permlink, c.last_edited, c.deleted, c.pending_payout_value, c.payout,
            ${HIVEMIND_POST_COLUMNS}
     FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
     JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink
     LEFT JOIN hivemind_app.hive_accounts ha ON ha.name = c.author
     ${hivemindPostJoins("c", "ha")}`,
    [keys.map(({ author }) => author), keys.map(({ permlink }) => permlink)],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
}


/**
 * Per author: hivemind's grey flag (reputation at or below its line, hive_accounts_view.is_grayed)
 * and whether a SHARED_MUTE_LISTS account mutes them (hivemind_app.muted, by its `following` index).
 * About 0.1 s for 2,400 authors (2026-12-20).
 */
async function authorStanding(query: MeteredQuery, authors: readonly string[]): Promise<Map<string, AuthorStandingFacts>> {
  const standing = new Map<string, AuthorStandingFacts>();
  for (const batch of chunks([...new Set(authors)], AUTHOR_BATCH_SIZE)) {
    const rows = await query<AuthorStandingFacts & { name: string }>(
      `SELECT v.name, ${authorStandingColumns("v", "$2::text[]")}
       FROM hivemind_app.hive_accounts_view v WHERE v.name = ANY($1::text[])`,
      [batch, SHARED_MUTE_LISTS],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    for (const row of rows) standing.set(row.name, row);
  }
  return standing;
}

/** Authors per standing lookup. */
const AUTHOR_BATCH_SIZE = 2_500;


/** State rows of `items` keyed with `contentKey`, and the standing of their authors. */
async function readState(
  query: MeteredQuery,
  items: readonly ContentKeys[],
): Promise<{ state: Map<string, HafsqlStateRow>; standing: Map<string, AuthorStandingFacts> }> {
  const state = new Map<string, HafsqlStateRow>();
  for (const batch of chunks(items, REFRESH_BATCH_SIZE)) {
    for (const row of await selectState(query, batch)) state.set(contentKey(row.author, row.permlink), row);
    await pauseBetweenPages();
  }
  const standing = await authorStanding(
    query,
    [...state.values()].map(({ author }) => author),
  );
  return { state, standing };
}

interface HafsqlReplyCountRow {
  author: string;
  permlink: string;
  replies: number;
}

const SOURCE_ID_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "source_id", type: "integer" },
  ],
};

const STATS_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  touch: "updated_at",
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "deleted", type: "boolean" },
    { name: "reply_count", type: "integer" },
    { name: "human_repliers", type: "integer" },
    { name: "engaged_repliers", type: "integer" },
    { name: "human_replies", type: "integer" },
    { name: "one_liner_replies", type: "integer" },
    { name: "moderation", type: "integer" },
    { name: "pending_payout_hbd", type: "bigint" },
    { name: "payout_hbd", type: "bigint" },
  ],
};

/**
 * Where the thread reply count scans `comments_table` from: below the lowest HafSQL id of the
 * items. Rows written by the chain source carry a negative stand-in id (`bridgeSourceId`) until
 * HafSQL rewrites them; those are left out, or the scan would cover the whole table.
 */
export function replyScanStart(items: readonly { sourceId: number }[]): number {
  const lowest = items.reduce((min, { sourceId }) => (sourceId > 0 ? Math.min(min, sourceId) : min), Infinity);
  return Number.isFinite(lowest) ? lowest - 1 : 0;
}

/** An item's state after publication, from HafSQL or the Hive API: what the refresh writes. */
interface RefreshedState {
  deleted: boolean;
  moderation: number;
  pending_payout_value: string | null;
  payout: string | null;
}

type HumanStats = Awaited<ReturnType<typeof humanReplyStats>>;

/** The ONE place a refreshed item becomes its STATS_WRITE row, whichever source read it. */
function statsRow(
  { author, permlink, kind }: { author: string; permlink: string; kind: ContentKind },
  current: RefreshedState,
  replyCount: number,
  human: HumanStats,
) {
  const humanStats = (kind === "SNAP" ? human.bySnap : human.byRoot).get(contentKey(author, permlink));
  return {
    author,
    permlink,
    deleted: current.deleted,
    reply_count: replyCount,
    human_repliers: humanStats?.humanRepliers ?? 0,
    engaged_repliers: humanStats?.engagedRepliers ?? 0,
    human_replies: humanStats?.humanReplies ?? 0,
    one_liner_replies: humanStats?.oneLinerReplies ?? 0,
    moderation: current.moderation,
    pending_payout_hbd: toMilliHbd(current.pending_payout_value),
    payout_hbd: toMilliHbd(current.payout),
  };
}

/**
 * Re-reads everything that changes after publication for content younger than
 * REFRESH_WINDOW_HOURS: deleted flag, payout, reply counts, moderation, and the body of anything
 * edited since we stored it. Idempotent: only rows whose values differ are written.
 *
 * Reply counts (HafSQL): for posts, every non-deleted reply in the thread (root_author /
 * root_permlink), one aggregate over the window's id range; for snaps, direct replies only (a
 * snap's root is the container). Human reply stats come from our own reply mirror
 * (`humanReplyStats`), so the automated-account list never travels to HafSQL.
 */
export async function refreshContent(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const since = new Date(Date.now() - REFRESH_WINDOW_HOURS * 3_600_000);

  const mirrored = await getDb().content.findMany({
    where: { createdAt: { gte: since } },
    select: { author: true, permlink: true, kind: true, sourceId: true, editedAt: true },
  });
  if (mirrored.length === 0) {
    await finishRun("refresh", { completed: true, count: 0, durationMs: 0 });
    return { stream: "refresh", read: 0, written: 0, hafsql: stats };
  }
  const { state, standing } = await readState(query, mirrored);
  if (state.size === 0) {
    // HafSQL has none of them: nothing to refresh, and no id range to scan.
    await finishRun("refresh", { completed: true, count: 0, durationMs: Math.round(performance.now() - started) });
    return { stream: "refresh", read: mirrored.length, written: 0, details: { missing: mirrored.length }, hafsql: stats };
  }
  // From the ids HafSQL has NOW, not the ones we stored: comments_table's ids change when the node
  // rebuilds it (2026-12-26), and a scan from stored ids would then count nothing.
  const fromId = replyScanStart([...state.values()].map(({ id }) => ({ sourceId: id })));

  // Reply counts: posts by thread root over the window's id range, snaps by direct parent.
  const replyCounts = new Map<string, number>();
  const threadRows = await query<HafsqlReplyCountRow>(
    `SELECT c.root_author AS author, c.root_permlink AS permlink, count(*)::int AS replies
     FROM hafsql.comments_table c
     WHERE c.id > $1 AND c.parent_author <> '' AND NOT c.deleted
     GROUP BY c.root_author, c.root_permlink`,
    [fromId],
    { timeoutMs: HAFSQL_TIMEOUT_MS },
  );
  for (const row of threadRows) replyCounts.set(contentKey(row.author, row.permlink), row.replies);

  const snaps = mirrored.filter(({ kind }) => kind === "SNAP");
  for (const batch of chunks(snaps, REFRESH_BATCH_SIZE)) {
    await pauseBetweenPages();
    const rows = await query<HafsqlReplyCountRow>(
      `SELECT c.parent_author AS author, c.parent_permlink AS permlink, count(*)::int AS replies
       FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
       JOIN hafsql.comments_table c ON c.parent_author = k.author AND c.parent_permlink = k.permlink
       WHERE c.id > $3 AND NOT c.deleted
       GROUP BY c.parent_author, c.parent_permlink`,
      [batch.map(({ author }) => author), batch.map(({ permlink }) => permlink), fromId],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    for (const row of rows) replyCounts.set(contentKey(row.author, row.permlink), row.replies);
  }
  const human = await humanReplyStats();

  // Bodies of content edited since we stored it, re-read and re-mapped by the one mapper.
  const edited = mirrored.filter(({ author, permlink, editedAt }) => {
    const lastEdited = state.get(contentKey(author, permlink))?.last_edited;
    return lastEdited != null && (editedAt === null || lastEdited.getTime() > editedAt.getTime());
  });
  let written = 0;
  for (const batch of chunks(edited, EDIT_BATCH_SIZE)) {
    await pauseBetweenPages();
    const rows = await selectByKeys<HafsqlContentRow>(query, CONTENT_COLUMNS, batch);
    const records = mapRows(rows);
    written += await inTransaction((tx) =>
      bulkUpsert(tx, CONTENT_WRITE, records.map(toContentColumns)),
    );
  }

  const updates = mirrored.flatMap((item) => {
    const key = contentKey(item.author, item.permlink);
    const current = state.get(key);
    if (!current) return [];
    return [
      statsRow(item, { ...current, moderation: moderationOfFacts(current, standing.get(item.author)) }, replyCounts.get(key) ?? 0, human),
    ];
  });
  for (const batch of chunks(updates, REFRESH_BATCH_SIZE)) {
    written += await inTransaction((tx) => bulkUpdate(tx, STATS_WRITE, batch));
  }
  // Stored ids follow HafSQL's current ones (renumbered tables, the chain source's stand-ins).
  const ids = [...state.values()].map(({ author, permlink, id }) => ({ author, permlink, source_id: id }));
  for (const batch of chunks(ids, REFRESH_BATCH_SIZE)) {
    written += await inTransaction((tx) => bulkUpdate(tx, SOURCE_ID_WRITE, batch));
  }

  const durationMs = Math.round(performance.now() - started);
  await finishRun("refresh", { completed: true, count: written, durationMs });
  return {
    stream: "refresh",
    read: mirrored.length,
    written,
    details: { edited: edited.length, missing: mirrored.length - state.size },
    hafsql: stats,
  };
}

const MODERATION_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  touch: "updated_at",
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "moderation", type: "integer" },
  ],
};

/**
 * Moderation for content not checked yet (`moderation IS NULL`, inside the refresh window): new
 * posts and snaps, so they are filtered before their first feed appearance instead of at the next
 * full refresh. The light pass runs it after `content`; at most REFRESH_BATCH_SIZE items, usually
 * a handful, so two HafSQL queries. An item hivemind has not indexed yet (it trails the chain by a
 * few blocks) gets its author's standing now and is checked again by the next refresh.
 */
export async function moderateNewContent(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const since = new Date(Date.now() - REFRESH_WINDOW_HOURS * 3_600_000);
  const unchecked = await getDb().content.findMany({
    where: { moderation: null, createdAt: { gte: since } },
    select: { author: true, permlink: true },
    orderBy: { id: "desc" },
    take: REFRESH_BATCH_SIZE,
  });
  let written = 0;
  if (unchecked.length > 0) {
    const { state, standing } = await readState(query, unchecked);
    const updates = [...state.values()].map((row) => ({
      author: row.author,
      permlink: row.permlink,
      moderation: moderationOfFacts(row, standing.get(row.author)),
    }));
    written = await inTransaction((tx) => bulkUpdate(tx, MODERATION_WRITE, updates));
  }
  const durationMs = Math.round(performance.now() - started);
  await finishRun("moderation", { completed: true, count: written, durationMs });
  return { stream: "moderation", read: unchecked.length, written, hafsql: stats };
}

// ---------------------------------------------------------------------------------------------
// The chain source of the mirror (docs/INGEST.md §9): when HafSQL is down or far behind, the
// ingest reads Hive API nodes instead. Bridge posts become the row the HafSQL path stores through
// the same row shape (`bridgeLookupRow`) and the same mapper (`toContentRecord`), and are written by
// the same write (CONTENT_WRITE), so search triggers, community and tag fields and snap detection
// behave the same. What the bridge cannot say is stored as the request-time fallback stores it
// (`listed` false, the id a negative stand-in), and the next HafSQL pass or refresh corrects it.

/** A bridge post as the mirror record and moderation mask the HafSQL path would give; null for a reply. */
export function bridgeMirrorRow(post: BridgePost): { record: ContentRecord; moderation: number } | null {
  const row = bridgeLookupRow(post, bridgeRoot(post));
  const record = toContentRecord(row);
  return record ? { record, moderation: moderationOfFacts(row, row) } : null;
}

const DELETED_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  touch: "updated_at",
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "deleted", type: "boolean" },
  ],
};

/** HafSQL ids of the given items already in the mirror, keyed with `contentKey`. */
async function storedSourceIds(tx: Tx, keys: readonly ContentKeys[]): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const rows = await tx.content.findMany({
    where: { OR: keys.map(({ author, permlink }) => ({ author, permlink })) },
    select: { author: true, permlink: true, sourceId: true },
  });
  return new Map(rows.map((row) => [contentKey(row.author, row.permlink), row.sourceId]));
}

/**
 * Writes posts and snaps read from the Hive API, and marks `deleted` items, inside the caller's
 * transaction. A row already mirrored keeps its HafSQL id (the bridge has none); a new row gets
 * the stand-in until HafSQL's content stream re-reads it. Moderation comes from the bridge's facts.
 * Returns rows inserted or changed.
 */
export async function writeChainContent(tx: Tx, posts: readonly BridgePost[], deleted: readonly ContentKeys[]): Promise<number> {
  const rows = posts.map(bridgeMirrorRow).filter((row) => row !== null);
  const ids = await storedSourceIds(tx, rows.map(({ record }) => record));
  const records = rows.map(({ record }) => ({ ...record, sourceId: ids.get(contentKey(record.author, record.permlink)) ?? record.sourceId }));
  let written = await bulkUpsert(tx, CONTENT_WRITE, records.map(toContentColumns));
  written += await bulkUpdate(
    tx,
    MODERATION_WRITE,
    rows.map(({ record, moderation }) => ({ author: record.author, permlink: record.permlink, moderation })),
  );
  written += await bulkUpdate(tx, DELETED_WRITE, deleted.map(({ author, permlink }) => ({ author, permlink, deleted: true })));
  return written;
}

/** Posts by key from the Hive API, BRIDGE_MAX_KEYS per batch; `calls` counts one per key. Missing keys are left out. */
export async function readBridgePostsMetered(keys: readonly ContentKeys[], calls: QueryStats): Promise<Map<string, BridgePost>> {
  const found = new Map<string, BridgePost>();
  for (const batch of chunks(keys, BRIDGE_MAX_KEYS)) {
    const started = performance.now();
    for (const post of await readBridgePosts(batch)) found.set(contentKey(post.author, post.permlink), post);
    recordCalls(calls, batch.length, performance.now() - started);
  }
  return found;
}

/**
 * The refresh on the chain (full pass, when the ingest runs on the Hive API): bridge.get_post for
 * the CHAIN_REFRESH_NEWEST newest items of the refresh window and the next CHAIN_REFRESH_ROTATING
 * of a rotation through it (cursor `chain-refresh`: the last content id refreshed), instead of every
 * item. Writes what `refreshContent` writes: payout, moderation, the deleted flag (a key the bridge
 * no longer has is deleted), edits (the whole row, through `writeChainContent`) and the reply count,
 * which is hivemind's `children` (every depth; for snaps HafSQL counts direct replies only, until
 * the next HafSQL refresh). Human reply stats come from our own reply mirror, as always.
 */
export async function refreshContentFromChain(): Promise<StreamResult> {
  const started = performance.now();
  const rpc = emptyQueryStats();
  const since = new Date(Date.now() - REFRESH_WINDOW_HOURS * 3_600_000);
  const select = { id: true, author: true, permlink: true, kind: true, editedAt: true } as const;
  const state = await readStreamState("chain-refresh");
  const after = Number(state.cursor ?? 0);
  const newest = await getDb().content.findMany({ where: { createdAt: { gte: since } }, select, orderBy: { createdAt: "desc" }, take: CHAIN_REFRESH_NEWEST });
  let rotating = await getDb().content.findMany({ where: { createdAt: { gte: since }, id: { gt: after } }, select, orderBy: { id: "asc" }, take: CHAIN_REFRESH_ROTATING });
  if (rotating.length < CHAIN_REFRESH_ROTATING) {
    // The end of the window: wrap around to its start.
    const wrapped = await getDb().content.findMany({ where: { createdAt: { gte: since }, id: { lte: after } }, select, orderBy: { id: "asc" }, take: CHAIN_REFRESH_ROTATING - rotating.length });
    rotating = [...rotating, ...wrapped];
  }
  const items = [...new Map([...newest, ...rotating].map((item) => [contentKey(item.author, item.permlink), item])).values()];
  const next = rotating.length > 0 ? String(rotating[rotating.length - 1].id) : state.cursor;

  const posts = await readBridgePostsMetered(items, rpc);
  const human = await humanReplyStats();
  const missing = items.filter(({ author, permlink }) => !posts.has(contentKey(author, permlink)));
  const edited = items.flatMap(({ author, permlink, editedAt }) => {
    const post = posts.get(contentKey(author, permlink));
    const lastEdited = post ? bridgeEditedAt(post) : null;
    return post && lastEdited && (editedAt === null || lastEdited.getTime() > editedAt.getTime()) ? [post] : [];
  });
  const updates = items.flatMap((item) => {
    const post = posts.get(contentKey(item.author, item.permlink));
    if (!post) return [];
    const facts = bridgeModerationFacts(post);
    return [statsRow(item, { deleted: false, moderation: moderationOfFacts(facts, facts), ...bridgePayout(post) }, post.children, human)];
  });
  const written = await commitPage("chain-refresh", state.cursor, next, async (tx) => {
    let count = await writeChainContent(tx, edited, missing);
    for (const batch of chunks(updates, REFRESH_BATCH_SIZE)) count += await bulkUpdate(tx, STATS_WRITE, batch);
    return count;
  });

  const durationMs = Math.round(performance.now() - started);
  await finishRun("refresh", { completed: true, count: written, durationMs });
  return {
    stream: "refresh",
    read: items.length,
    written,
    details: { edited: edited.length, missing: missing.length },
    hafsql: emptyQueryStats(),
    rpc,
  };
}

/** Rows per derived-columns batch (bodies and titles, from our own database). */
const DERIVED_BATCH_SIZE = 500;

const DERIVED_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "excerpt", type: "text" },
    { name: "title_fingerprint", type: "text" },
  ],
};

/**
 * Derives the columns the mapper computes from a row's own body and title (excerpt, title
 * fingerprint) for stored rows that lack one, with no HafSQL: rows from before a column existed,
 * and every row after a rule change (the migration that changes a rule sets its column to NULL).
 * A no-op once every row has both.
 */
export async function backfillDerived(): Promise<StreamResult> {
  const started = performance.now();
  let written = 0;
  let read = 0;
  for (let afterId = 0; ; ) {
    const rows = await getDb().content.findMany({
      where: { id: { gt: afterId }, OR: [{ excerpt: null }, { titleFingerprint: null }] },
      select: { id: true, author: true, permlink: true, body: true, title: true },
      orderBy: { id: "asc" },
      take: DERIVED_BATCH_SIZE,
    });
    if (rows.length === 0) break;
    read += rows.length;
    afterId = rows[rows.length - 1].id;
    const updates = rows.map(({ author, permlink, body, title }) => ({
      author,
      permlink,
      excerpt: excerptOf(body),
      title_fingerprint: storedTitleFingerprint(title),
    }));
    written += await inTransaction((tx) => bulkUpdate(tx, DERIVED_WRITE, updates));
    if (rows.length < DERIVED_BATCH_SIZE) break;
  }
  const durationMs = Math.round(performance.now() - started);
  await finishRun("derived", { completed: true, count: written, durationMs });
  return { stream: "derived", read, written, hafsql: emptyQueryStats() };
}

/** Snaps per `snap-communities` batch (one keyed HafSQL query each). */
const SNAP_COMMUNITY_BATCH_SIZE = 500;

const SNAP_COMMUNITY_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "snap_community", type: "text" },
  ],
};

/**
 * Fills `content.snap_community` for stored snaps that lack it (null): snaps mirrored before the
 * column existed (migration 20261225090000). The marker is in json_metadata, which the mirror does
 * not keep, so their tags are read again from HafSQL by key (the unique (author, permlink) index,
 * `unnest` of the keys as `chainContentByKeys` does). A snap HafSQL no longer has gets "" (none).
 * New snaps get the column from the mapper, so this is a no-op once the backlog is done.
 */
export async function backfillSnapCommunities(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  let written = 0;
  let read = 0;
  for (let afterId = 0; ; ) {
    const rows = await getDb().content.findMany({
      where: { id: { gt: afterId }, kind: "SNAP", snapCommunity: null },
      select: { id: true, author: true, permlink: true },
      orderBy: { id: "asc" },
      take: SNAP_COMMUNITY_BATCH_SIZE,
    });
    if (rows.length === 0) break;
    read += rows.length;
    afterId = rows[rows.length - 1].id;
    if (read > rows.length) await pauseBetweenPages();
    const found = await query<{ author: string; permlink: string; tags: unknown }>(
      `SELECT c.author, c.permlink, c.tags
       FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
       JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink`,
      [rows.map(({ author }) => author), rows.map(({ permlink }) => permlink)],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    const tags = new Map(found.map((row) => [contentKey(row.author, row.permlink), row.tags]));
    const updates = rows.map(({ author, permlink }) => ({
      author,
      permlink,
      snap_community: taggedCommunityOf(tags.get(contentKey(author, permlink))) ?? "",
    }));
    written += await inTransaction((tx) => bulkUpdate(tx, SNAP_COMMUNITY_WRITE, updates));
    if (rows.length < SNAP_COMMUNITY_BATCH_SIZE) break;
  }
  const durationMs = Math.round(performance.now() - started);
  await finishRun("snap-communities", { completed: true, count: written, durationMs });
  return { stream: "snap-communities", read, written, hafsql: stats };
}

/** Rows per `languages` batch, and batches per pass: a bounded pass (10,000 rows), the rest next pass. */
const LANGUAGE_BATCH_SIZE = 500;
const LANGUAGE_BATCHES_PER_PASS = 20;

const LANGUAGE_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "language", type: "text" },
  ],
};

/**
 * Fills `content.language` for stored rows that lack it (null): rows mirrored before the mapper
 * detected it. From the stored title and body (`detectLanguage`), no HafSQL. At most
 * LANGUAGE_BATCHES_PER_PASS batches per pass, so the first passes after deploy stay short; new
 * rows get it from the mapper, so this is a no-op once the backlog is done.
 */
export async function backfillLanguages(): Promise<StreamResult> {
  const started = performance.now();
  let written = 0;
  let read = 0;
  let done = false;
  for (let afterId = 0, batch = 0; batch < LANGUAGE_BATCHES_PER_PASS; batch += 1) {
    const rows = await getDb().content.findMany({
      where: { id: { gt: afterId }, language: null },
      select: { id: true, kind: true, author: true, permlink: true, title: true, body: true },
      orderBy: { id: "asc" },
      take: LANGUAGE_BATCH_SIZE,
    });
    read += rows.length;
    if (rows.length > 0) {
      afterId = rows[rows.length - 1].id;
      const updates = rows.map(({ kind, author, permlink, title, body }) => ({
        author,
        permlink,
        language: detectLanguage(kind === "SNAP" ? "" : title, body),
      }));
      written += await inTransaction((tx) => bulkUpdate(tx, LANGUAGE_WRITE, updates));
    }
    if (rows.length < LANGUAGE_BATCH_SIZE) {
      done = true;
      break;
    }
  }
  const durationMs = Math.round(performance.now() - started);
  await finishRun("languages", { completed: done, count: written, durationMs });
  return { stream: "languages", read, written, hafsql: emptyQueryStats() };
}

/** Rows per `video-embeds` batch, and batches per pass: a bounded pass (10,000 rows), the rest next pass. */
const VIDEO_EMBED_BATCH_SIZE = 500;
const VIDEO_EMBED_BATCHES_PER_PASS = 20;

const VIDEO_EMBED_WRITE: BulkWrite = {
  table: "content",
  key: ["author", "permlink"],
  columns: [
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "video_embed", type: "text" },
  ],
};

/**
 * Fills `content.video_embed` for stored rows that lack it (null): rows mirrored before the column
 * existed (migration 20261228090000). From the stored body (`leadVideoOf`), no HafSQL. At most
 * VIDEO_EMBED_BATCHES_PER_PASS batches per pass; new and edited rows get it from the mapper, so this
 * is a no-op once the backlog is done.
 */
export async function backfillVideoEmbeds(): Promise<StreamResult> {
  const started = performance.now();
  let written = 0;
  let read = 0;
  let done = false;
  for (let afterId = 0, batch = 0; batch < VIDEO_EMBED_BATCHES_PER_PASS; batch += 1) {
    const rows = await getDb().content.findMany({
      where: { id: { gt: afterId }, videoEmbed: null },
      select: { id: true, author: true, permlink: true, body: true },
      orderBy: { id: "asc" },
      take: VIDEO_EMBED_BATCH_SIZE,
    });
    read += rows.length;
    if (rows.length > 0) {
      afterId = rows[rows.length - 1].id;
      const updates = rows.map(({ author, permlink, body }) => ({ author, permlink, video_embed: leadVideoOf(body) ?? "" }));
      written += await inTransaction((tx) => bulkUpdate(tx, VIDEO_EMBED_WRITE, updates));
    }
    if (rows.length < VIDEO_EMBED_BATCH_SIZE) {
      done = true;
      break;
    }
  }
  const durationMs = Math.round(performance.now() - started);
  await finishRun("video-embeds", { completed: done, count: written, durationMs });
  return { stream: "video-embeds", read, written, hafsql: emptyQueryStats() };
}

/**
 * Recurring-series and template counts for posts in the refresh window (RECOMMENDER §6), one SQL
 * statement on our own database: for each post, how many posts by the same author with the same
 * title fingerprint (`series_count`) and the same body fingerprint (`template_count`) were created
 * in the SERIES.windowDays ending at it, itself included. Bodies under TEMPLATE.minWords words
 * count 1 (image-only posts all share a skeleton). Only changed rows are written.
 */
export async function computeSeries(): Promise<StreamResult> {
  const started = performance.now();
  const since = new Date(Date.now() - REFRESH_WINDOW_HOURS * 3_600_000);
  // Counting needs the posts of one more window before the oldest post updated.
  const from = new Date(since.getTime() - SERIES.windowDays * 86_400_000);
  const window = `${SERIES.windowDays} days`;
  const written = await getDb().$executeRaw`
    UPDATE content t SET series_count = s.series_count, template_count = s.template_count
    FROM (
      SELECT id, created_at,
        CASE WHEN title_fingerprint IS NULL OR title_fingerprint = '' THEN 1
             ELSE count(*) OVER (PARTITION BY author, title_fingerprint ORDER BY created_at
                                 RANGE BETWEEN ${window}::interval PRECEDING AND CURRENT ROW)
        END AS series_count,
        CASE WHEN word_count < ${TEMPLATE.minWords} THEN 1
             ELSE count(*) FILTER (WHERE word_count >= ${TEMPLATE.minWords})
                  OVER (PARTITION BY author, body_fingerprint ORDER BY created_at
                        RANGE BETWEEN ${window}::interval PRECEDING AND CURRENT ROW)
        END AS template_count
      FROM content
      WHERE kind = 'POST' AND created_at >= ${from}
    ) s
    WHERE t.id = s.id AND s.created_at >= ${since}
      AND (t.series_count, t.template_count) IS DISTINCT FROM (s.series_count::int, s.template_count::int)`;
  const durationMs = Math.round(performance.now() - started);
  await finishRun("series", { completed: true, count: written, durationMs });
  return { stream: "series", read: 0, written, hafsql: emptyQueryStats() };
}

/** Deletes mirrored posts and snaps older than RETENTION_DAYS. */
export async function pruneContent(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
  const { count } = await getDb().content.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}

// ---------------------------------------------------------------------------------------------
// Request-time reads (pages), for content outside the mirror.

/** A request waits at most this long for one key lookup; a page must not hang on the shared node. */
const LOOKUP_TIMEOUT_MS = 5_000;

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

interface HafsqlLookupRow extends HafsqlContentRow, HivemindPostFacts, AuthorStandingFacts {
  root_author: string;
  root_permlink: string;
  children: number | null;
}

/** What `chainContentByKeys` reads per key. */
const CHAIN_LOOKUP_SQL = `SELECT ${CONTENT_COLUMNS}, c.root_author, c.root_permlink, hp.children, ${HIVEMIND_POST_COLUMNS},
         ${authorStandingColumns("ha", "$3::text[]")}
  FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
  JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink
  LEFT JOIN hivemind_app.hive_accounts_view ha ON ha.name = c.author
  ${hivemindPostJoins("c", "ha")}`;

/** The ONE place a lookup row becomes a ChainContent. */
function toChainContent(row: HafsqlLookupRow, source: ReadSource): ChainContent {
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

/** Keys per request-time lookup: a page's worth (profile tabs ask for 21, likes for 20). */
const LOOKUP_MAX_KEYS = 100;

async function readContentByKeys(keys: readonly ContentKeys[], { freshOnMiss }: { freshOnMiss: boolean }): Promise<Map<string, ChainContent>> {
  const found = new Map<string, ChainContent>();
  if (keys.length === 0) return found;
  const { value: rows, source } = await readLookupRows(keys, freshOnMiss);
  for (const row of rows) found.set(contentKey(row.author, row.permlink), toChainContent(row, source));
  return found;
}

/** The lookup rows of `keys` (at most LOOKUP_MAX_KEYS) with their source: the ONE chain read by key. */
function readLookupRows(keys: readonly ContentKeys[], freshOnMiss: boolean) {
  const [only] = keys;
  // One item by its key (`chainContentByKey`, `chainContentPresence`): the proxy's existence check
  // and the page read it moments apart, so they share one HafSQL query.
  if (keys.length === 1 && freshOnMiss) return shareRecentRead(`content.byKey:${contentKey(only.author, only.permlink)}`, () => readLookupRowsNow(keys, true));
  return readLookupRowsNow(keys, freshOnMiss);
}

function readLookupRowsNow(keys: readonly ContentKeys[], freshOnMiss: boolean) {
  const shown = keys.slice(0, LOOKUP_MAX_KEYS);
  return readWithFallback<HafsqlLookupRow[]>({
    name: "content.byKeys",
    budget: "lookup",
    primary: () =>
      hafsql.query<HafsqlLookupRow>(
        CHAIN_LOOKUP_SQL,
        [shown.map(({ author }) => author), shown.map(({ permlink }) => permlink), SHARED_MUTE_LISTS],
        { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 2 },
      ),
    // At most BRIDGE_MAX_KEYS keys (one bridge.get_post each, a few at a time).
    fallback: async () => (await readBridgePosts(shown)).map((post) => bridgeLookupRow(post, bridgeRoot(post))),
    isMiss: freshOnMiss ? (found) => found.length === 0 : undefined,
  });
}

/**
 * Hive comments (posts, snaps or replies) by their keys, straight from HafSQL: comments_table by
 * its unique (author, permlink) index (`unnest` of the keys: a constant author makes the planner
 * pick the (author, id) index and scan every row of a busy author instead), hivemind's flags and
 * the author's standing through unique indexes, in one query (21 keys: 1 ms on the node, about
 * 0.18 s round trip, 2026-12-23). For pages asked for content the mirror does not hold (older than
 * RETENTION_DAYS, newer than the last ingest pass, or a reply). Keyed with `contentKey`; a missing
 * key does not exist. When HafSQL is unavailable, from the Hive API (`bridge.get_post` per key, at
 * most BRIDGE_MAX_KEYS). Throws when both fail; the caller decides what the page shows.
 */
export async function chainContentByKeys(keys: readonly ContentKeys[]): Promise<Map<string, ChainContent>> {
  return readContentByKeys(keys, { freshOnMiss: false });
}

/**
 * Any Hive comment by its key, or null when it does not exist. Also asks the Hive API when HafSQL
 * does not have it, so content published a moment ago (HafSQL lags the chain by a few blocks) can
 * be read at once: the post, comment and snap pages and the publish check use this.
 */
export async function chainContentByKey(author: string, permlink: string): Promise<ChainContent | null> {
  return (await readContentByKeys([{ author, permlink }], { freshOnMiss: true })).get(contentKey(author, permlink)) ?? null;
}

/**
 * Whether one Hive comment exists on chain, for the proxy's existence check (src/domain/existence):
 * `live` or `deleted` when found, `missing` only when HafSQL and the Hive API both do not have it
 * (`missConfirmed`), `unknown` when only one source could answer, `unavailable` when none could
 * (an outage, or HafSQL reserved and the Hive API refusing). Never throws.
 */
export async function chainContentPresence(author: string, permlink: string): Promise<"live" | "deleted" | "missing" | "unknown" | "unavailable"> {
  try {
    const { value: rows, missConfirmed } = await readLookupRows([{ author, permlink }], true);
    const [row] = rows;
    if (row) return row.deleted ? "deleted" : "live";
    return missConfirmed ? "missing" : "unknown";
  } catch (error) {
    return hafsqlOutageOf(error) === null ? "unknown" : "unavailable";
  }
}

// ---------------------------------------------------------------------------------------------
// One author's content from the chain, newest first (profile tabs past the mirror)

/** What a profile tab lists: root posts, snaps, or replies outside snaps. */
export type AuthorContentKind = "post" | "snap" | "comment";

/** The thread a reply belongs to, for "on <title> by @author". */
export interface ThreadRoot {
  author: string;
  permlink: string;
  title: string;
}

export interface AuthorChainPage {
  items: { content: ChainContent; root: ThreadRoot | null }[];
  /** The hivemind id to continue before, or null at the end. */
  nextBeforeId: number | null;
}

/**
 * Snaps and replies sit among all of an author's comments (a bot writes thousands a day), so one
 * page scans at most this many of the author's newest comments for them. A page may then hold
 * fewer items than asked (even none) and still continue. 500 rows: 5–15 ms on the node.
 */
export const AUTHOR_SCAN_BUDGET = 500;

interface HafsqlAuthorKeyRow {
  /** Null on the one summary row of a scanned window with no match (snaps and replies). */
  id: number | null;
  permlink: string | null;
  root_author: string | null;
  root_permlink: string | null;
  root_title: string | null;
  /** Lowest id of the scanned window and its size (snaps and replies only). */
  scanned_to: number | null;
  scanned: string | null;
}

/** Largest hivemind id: "before" for the first page. */
const MAX_HIVEMIND_ID = 2_147_483_647;
const MAX_HIVEMIND_ID_SQL = String(MAX_HIVEMIND_ID);

/**
 * The hivemind id of a key, by `hive_posts_ux1 (author_id, permlink_id, counter_deleted)`; NULL when
 * absent. Used for "before this id" where a page goes on after a key: where the mirror ends (its last
 * shown item) or after a Hive API page. THE exclusive boundary between the mirror and the chain:
 * never a time, because the mirror's `created_at` (comments_table's `created`) and hivemind's
 * `created_at` can differ by a block (evertonwap/natal-de-40-c-como: 10:21:06 vs 10:21:03), so a
 * "created before the mirror's last post" bound let that very post through again.
 */
const keyIdSql = (author: string, permlink: string) => `SELECT lp.id FROM hivemind_app.hive_posts lp
      JOIN hivemind_app.hive_accounts la ON la.id = lp.author_id
      JOIN hivemind_app.hive_permlink_data lpd ON lpd.id = lp.permlink_id
      WHERE la.name = ${author} AND lpd.permlink = ${permlink} AND lp.counter_deleted = 0`;

/** `hp.id` below the page's start: the id given, else the key's id (`keyIdSql`), else from the newest. */
const idBeforeSql = (column: string, before: string, author: string, permlink: string) =>
  `${column} < COALESCE(${before}::int, (${keyIdSql(author, permlink)}), ${MAX_HIVEMIND_ID_SQL})`;

/**
 * The keys of one page, from hivemind's indexes (measured 2026-12-23):
 * - posts: `hive_posts (author_id, id DESC) WHERE depth = 0`, a partial index of root posts only
 *   (2–4 ms however many comments the author writes);
 * - snaps and replies: the author's newest AUTHOR_SCAN_BUDGET comments by `(author_id, id DESC)`,
 *   kept when the parent (snaps) or the thread's root (replies) is or is not a snap container.
 * comments_table's own `(author, created)` index is not used for this: for an author who only
 * comments it reads every row looking for a root post (a reply bot: past the 20 s timeout).
 */
const AUTHOR_KEYS_SQL: Readonly<Record<AuthorContentKind, string>> = {
  post: `SELECT hp.id, pd.permlink::text AS permlink
    FROM hivemind_app.hive_posts hp
    JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
    WHERE hp.author_id = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
      AND hp.depth = 0 AND hp.counter_deleted = 0 AND ${idBeforeSql("hp.id", "$2", "$1", "$5")}
      AND ($3::timestamptz IS NULL OR hp.created_at < ($3::timestamptz AT TIME ZONE 'utc'))
    ORDER BY hp.id DESC LIMIT $4`,
  snap: `WITH recent AS MATERIALIZED (
      SELECT hp.id, hp.parent_id, hp.permlink_id, hp.depth FROM hivemind_app.hive_posts hp
      WHERE hp.author_id = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
        AND hp.counter_deleted = 0 AND hp.depth > 0 AND ${idBeforeSql("hp.id", "$2", "$1", "$7")}
        AND ($3::timestamptz IS NULL OR hp.created_at < ($3::timestamptz AT TIME ZONE 'utc'))
      ORDER BY hp.id DESC LIMIT $5),
    window_ AS (SELECT min(id) AS scanned_to, count(*) AS scanned FROM recent)
    SELECT m.id, m.permlink, w.scanned_to, w.scanned
    FROM window_ w LEFT JOIN (
      SELECT r.id, pd.permlink::text AS permlink
      FROM recent r
      JOIN hivemind_app.hive_posts parent ON parent.id = r.parent_id
      JOIN hivemind_app.hive_accounts pa ON pa.id = parent.author_id
      JOIN hivemind_app.hive_permlink_data pd ON pd.id = r.permlink_id
      WHERE r.depth = 1 AND pa.name = ANY($6::text[])
      ORDER BY r.id DESC LIMIT $4) m ON true
    ORDER BY m.id DESC NULLS LAST`,
  comment: `WITH recent AS MATERIALIZED (
      SELECT hp.id, hp.root_id, hp.permlink_id FROM hivemind_app.hive_posts hp
      WHERE hp.author_id = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
        AND hp.counter_deleted = 0 AND hp.depth > 0 AND ${idBeforeSql("hp.id", "$2", "$1", "$7")}
        AND ($3::timestamptz IS NULL OR hp.created_at < ($3::timestamptz AT TIME ZONE 'utc'))
      ORDER BY hp.id DESC LIMIT $5),
    window_ AS (SELECT min(id) AS scanned_to, count(*) AS scanned FROM recent)
    SELECT m.*, w.scanned_to, w.scanned
    FROM window_ w LEFT JOIN (
      SELECT r.id, pd.permlink::text AS permlink, ra.name::text AS root_author, rpd.permlink::text AS root_permlink,
        rd.title AS root_title
      FROM recent r
      JOIN hivemind_app.hive_posts root ON root.id = r.root_id
      JOIN hivemind_app.hive_accounts ra ON ra.id = root.author_id
      JOIN hivemind_app.hive_permlink_data rpd ON rpd.id = root.permlink_id
      LEFT JOIN hivemind_app.hive_post_data rd ON rd.id = root.id
      JOIN hivemind_app.hive_permlink_data pd ON pd.id = r.permlink_id
      WHERE ra.name <> ALL($6::text[])
      ORDER BY r.id DESC LIMIT $4) m ON true
    ORDER BY m.id DESC NULLS LAST`,
};


/**
 * One page of `author`'s posts, snaps or replies from the chain, newest first: the keys from
 * hivemind (AUTHOR_KEYS_SQL), then the content by key (`chainContentByKeys`), in two round trips
 * (about 0.2 s each). At most `limit` items, plus whether there is more. Deleted content is left
 * out; visibility is the caller's (the public rule, or everything on the owner's own profile).
 * Null when HafSQL is unavailable or slower than its budget (there is no Hive API reader for these
 * pages): the list shows what it has with a notice, and its cursor tries again later.
 */
export async function authorChainPage(author: string, kind: AuthorContentKind, after: ChainAfter, limit: number): Promise<AuthorChainPage | null> {
  return (await nullWhenRefused(`content.author.${kind}`, () => readAuthorChainPage(author, kind, after, limit))) ?? null;
}

async function readAuthorChainPage(author: string, kind: AuthorContentKind, after: ChainAfter, limit: number): Promise<AuthorChainPage | null> {
  const { value: keyRows } = await readWithFallback<HafsqlAuthorKeyRow[] | null>({
    name: `content.author${kind === "post" ? "Posts" : kind === "snap" ? "Snaps" : "Comments"}Page`,
    budget: "list",
    primary: () =>
      hafsql.query<HafsqlAuthorKeyRow>(
        AUTHOR_KEYS_SQL[kind],
        [
          author,
          after.beforeId,
          after.createdBefore?.toISOString() ?? null,
          limit + 1,
          ...(kind === "post" ? [] : [AUTHOR_SCAN_BUDGET, SNAP_CONTAINERS]),
          // The key the page goes on after (the mirror's last item): its id is the exclusive start.
          after.last?.author === author ? after.last.permlink : null,
        ],
        { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 2 },
      ),
    // No Hive API read pages like hivemind's ids (docs/HAFSQL_NOTES.md §16): "cannot read now".
    fallback: async () => null,
  });
  if (keyRows === null) return null;
  const matches = keyRows.filter((row): row is HafsqlAuthorKeyRow & { id: number; permlink: string } => row.id !== null && row.permlink !== null);
  const shown = matches.slice(0, limit);
  const contents = await chainContentByKeys(shown.map(({ permlink }) => ({ author, permlink })));
  const items = shown.flatMap((row) => {
    const content = contents.get(contentKey(author, row.permlink));
    if (!content || content.deleted) return [];
    const root =
      row.root_author && row.root_permlink
        ? { author: row.root_author, permlink: row.root_permlink, title: row.root_title?.trim() ?? "" }
        : null;
    return [{ content, root }];
  });
  return { items, nextBeforeId: nextBeforeId(matches, keyRows[0], limit) };
}

/**
 * Where the next page starts: after the last item shown when there are more matches, else, when
 * the scan budget ran out before the author's comments did, below the window scanned; else the end.
 */
export function nextBeforeId(
  matches: readonly { id: number }[],
  window: Pick<HafsqlAuthorKeyRow, "scanned" | "scanned_to"> | undefined,
  limit: number,
): number | null {
  if (matches.length > limit) return matches[limit - 1].id;
  return window && Number(window.scanned ?? 0) >= AUTHOR_SCAN_BUDGET ? window.scanned_to : null;
}

// ---------------------------------------------------------------------------------------------
// A community's or a topic's root posts from the chain, newest first (their New past the mirror)

/** A list of root posts the chain can continue: a community's, or a topic's (a tag in stored form). */
export type ChainListScope = { kind: "community"; name: string } | { kind: "topic"; tag: string };

/**
 * The keys of one page, from hivemind's indexes (measured 2026-12-27, docs/HAFSQL_NOTES.md §18):
 * - a community: `hive_posts (community_id, id DESC) WHERE NOT is_pinned AND depth = 0 AND
 *   counter_deleted = 0`, a partial index of the community's unpinned root posts (pinned ones are the
 *   page's pinned row, as on Hive front-ends);
 * - a topic: `hive_post_tags (tag_id, post_id DESC)`, then the post by its primary key (root posts,
 *   not deleted).
 * 0.17–0.28 s round trip whatever the community's or tag's size. `$2` is the hivemind id to continue
 * before; when the page before came from the Hive API fallback (no id), the id of `$5/$6`, the last
 * key shown, by hive_posts' unique (author, permlink) index; else from the newest. `$3` bounds the
 * first chain page below the oldest post the mirror showed (zone-less UTC column, so converted).
 */
const SCOPE_KEYS_SQL: Readonly<Record<ChainListScope["kind"], string>> = {
  community: `SELECT hp.id, ha.name::text AS author, pd.permlink::text AS permlink
    FROM hivemind_app.hive_posts hp
    JOIN hivemind_app.hive_accounts ha ON ha.id = hp.author_id
    JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
    WHERE hp.community_id = (SELECT id FROM hivemind_app.hive_communities WHERE name = $1)
      AND NOT hp.is_pinned AND hp.depth = 0 AND hp.counter_deleted = 0
      AND ${idBeforeSql("hp.id", "$2", "$5", "$6")}
      AND ($3::timestamptz IS NULL OR hp.created_at < ($3::timestamptz AT TIME ZONE 'utc'))
    ORDER BY hp.id DESC LIMIT $4`,
  topic: `SELECT hp.id, ha.name::text AS author, pd.permlink::text AS permlink
    FROM hivemind_app.hive_post_tags pt
    JOIN hivemind_app.hive_posts hp ON hp.id = pt.post_id
    JOIN hivemind_app.hive_accounts ha ON ha.id = hp.author_id
    JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
    WHERE pt.tag_id = (SELECT id FROM hivemind_app.hive_tag_data WHERE tag = $1)
      AND ${idBeforeSql("pt.post_id", "$2", "$5", "$6")}
      AND hp.depth = 0 AND hp.counter_deleted = 0
      AND ($3::timestamptz IS NULL OR hp.created_at < ($3::timestamptz AT TIME ZONE 'utc'))
    ORDER BY pt.post_id DESC LIMIT $4`,
};

export interface ChainListPage {
  items: ChainContent[];
  /** Where the next page starts, or null at the chain's end. */
  next: ChainAfter | null;
}

/**
 * One page of a community's or a topic's root posts from the chain, newest first, after `after`:
 * the keys from hivemind (SCOPE_KEYS_SQL), then the posts by key (`chainContentByKeys`, two round
 * trips, about 0.2 s each); when HafSQL is unavailable or slow, one `bridge.get_ranked_posts`
 * (sort `created`, the community or tag, after the last key shown) mapped by the same lookup
 * mapper. At most `limit` posts, deleted ones left out; visibility is the caller's (the public
 * rule). Throws when both sources fail.
 */
export async function scopeChainPage(scope: ChainListScope, after: ChainAfter, limit: number): Promise<ChainListPage | null> {
  return nullWhenRefused(`content.${scope.kind}Page`, () => readScopeChainPage(scope, after, limit));
}

async function readScopeChainPage(scope: ChainListScope, after: ChainAfter, limit: number): Promise<ChainListPage> {
  const name = scope.kind === "community" ? scope.name : scope.tag;
  const { value } = await readWithFallback<{ keys: HafsqlScopeKeyRow[] } | { posts: BridgePost[] }>({
    name: `content.${scope.kind}Page`,
    budget: "list",
    primary: async () => ({
      keys: await hafsql.query<HafsqlScopeKeyRow>(
        SCOPE_KEYS_SQL[scope.kind],
        [name, after.beforeId, after.createdBefore?.toISOString() ?? null, limit + 1, after.last?.author ?? null, after.last?.permlink ?? null],
        { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 2 },
      ),
    }),
    // Always a full batch (hivemind's cap is a page, so "one more" cannot be asked): a full answer
    // means there may be more, and the next page starts after its last post.
    fallback: async () => ({ posts: await readBridgeRankedPosts(name, after.last ?? null, BRIDGE_RANKED_MAX) }),
  });
  if ("keys" in value) {
    const shown = value.keys.slice(0, limit);
    const contents = await chainContentByKeys(shown);
    const items = shown.flatMap(({ author, permlink }) => {
      const content = contents.get(contentKey(author, permlink));
      return content && !content.deleted ? [content] : [];
    });
    const last = shown.at(-1);
    return { items, next: value.keys.length > limit && last ? { beforeId: last.id, createdBefore: null, last: { author: last.author, permlink: last.permlink } } : null };
  }
  const posts = bridgeListPage(value.posts, after, scope.kind === "community");
  const shown = posts.slice(0, limit);
  const items = shown.map((post) => toChainContent(bridgeLookupRow(post, null), "fallback")).filter((content) => !content.deleted);
  return { items, next: bridgeListNext(value.posts, posts, after, limit) };
}

/**
 * Where a fallback page's list goes on (pure): after its last shown post when more passed the
 * filters than a page holds; else, when the node gave a full batch, after the batch's last post
 * (everything in it was looked at); else the list has ended.
 */
export function bridgeListNext(batch: readonly BridgePost[], kept: readonly BridgePost[], after: ChainAfter, limit: number): ChainAfter | null {
  if (kept.length > limit) {
    const last = kept[limit - 1];
    return { beforeId: null, createdBefore: last.created, last: { author: last.author, permlink: last.permlink } };
  }
  const end = batch.at(-1);
  if (batch.length < BRIDGE_RANKED_MAX || !end) return null;
  return { beforeId: null, createdBefore: after.createdBefore, last: { author: end.author, permlink: end.permlink } };
}

interface HafsqlScopeKeyRow {
  id: number;
  author: string;
  permlink: string;
}

/**
 * What a `bridge.get_ranked_posts` "created" answer holds for this page, newest first: root posts
 * only, without the key it started after (nodes differ on whether they repeat it), older than the
 * mirror's oldest when the page starts below it, and, in a community read from the top, without the
 * pinned posts hivemind puts first (the feed's pinned row shows them; HafSQL's read leaves them out
 * too). Pure.
 */
export function bridgeListPage(posts: readonly BridgePost[], after: ChainAfter, community: boolean): BridgePost[] {
  return posts.filter(
    (post) =>
      post.depth === 0 &&
      !(after.last && post.author === after.last.author && post.permlink === after.last.permlink) &&
      (after.createdBefore === null || post.created.getTime() < after.createdBefore.getTime()) &&
      !(community && !after.last && post.stats.is_pinned === true),
  );
}

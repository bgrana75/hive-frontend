import "server-only";

import type { QueryResultRow } from "pg";

import { humanReplyStats } from "@/domain/comment/comment.data";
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
  type BulkWrite,
  type MeteredQuery,
} from "@/domain/ingest/ingest.data";
import {
  emptyQueryStats,
  REFRESH_WINDOW_HOURS,
  RETENTION_DAYS,
  type StreamResult,
} from "@/domain/ingest/ingest";
import { chunks } from "@/lib/chunks";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";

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
  normaliseTags,
  SHARED_MUTE_LISTS,
  SNAP_CONTAINERS,
  titleFingerprint,
  toMilliHbd,
  wordCount,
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
 * SNAP_CONTAINERS. Mirrors `contentKindOf`.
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
  app: string | null;
  appName: string | null;
  images: string[];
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
    app,
    appName,
    images: contentImages(row.metadata, body),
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
    { name: "app", type: "text" },
    { name: "app_name", type: "text" },
    { name: "images", type: "text[]" },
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
  app: record.app,
  app_name: record.appName,
  images: record.images,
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
  for (;;) {
    const rows = await query<HafsqlContentRow>(
      `SELECT ${CONTENT_COLUMNS} FROM hafsql.comments_table c
       WHERE c.id > $1 AND NOT c.deleted AND ${isMirrored("$2::text[]")}
       ORDER BY c.id LIMIT $3`,
      [cursor, SNAP_CONTAINERS, CONTENT_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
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
  return { stream: "content", read, written, details: { pages }, hafsql: stats };
}

/** A mirrored item's current state on chain, with hivemind's moderation facts. */
interface HafsqlStateRow extends HivemindPostFacts {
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
    `SELECT c.author, c.permlink, c.last_edited, c.deleted, c.pending_payout_value, c.payout,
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
  const fromId = mirrored.reduce((min, { sourceId }) => Math.min(min, sourceId), Infinity) - 1;

  const { state, standing } = await readState(query, mirrored);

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

  const updates = mirrored.flatMap(({ author, permlink, kind }) => {
    const key = contentKey(author, permlink);
    const current = state.get(key);
    if (!current) return [];
    const humanStats = (kind === "SNAP" ? human.bySnap : human.byRoot).get(key);
    return [
      {
        author,
        permlink,
        deleted: current.deleted,
        reply_count: replyCounts.get(key) ?? 0,
        human_repliers: humanStats?.humanRepliers ?? 0,
        engaged_repliers: humanStats?.engagedRepliers ?? 0,
        human_replies: humanStats?.humanReplies ?? 0,
        one_liner_replies: humanStats?.oneLinerReplies ?? 0,
        moderation: moderationOfFacts(current, standing.get(author)),
        pending_payout_hbd: toMilliHbd(current.pending_payout_value),
        payout_hbd: toMilliHbd(current.payout),
      },
    ];
  });
  for (const batch of chunks(updates, REFRESH_BATCH_SIZE)) {
    written += await inTransaction((tx) => bulkUpdate(tx, STATS_WRITE, batch));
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
}

interface HafsqlLookupRow extends HafsqlContentRow, HivemindPostFacts, AuthorStandingFacts {
  root_author: string;
  root_permlink: string;
  children: number | null;
}

/**
 * Any Hive comment by its key, straight from HafSQL: comments_table by its unique (author,
 * permlink) index, hivemind's flags and the author's standing through unique indexes, in one query
 * (0.1-0.2 ms on the node, about 0.18 s round trip, 2026-12-20). For a page asked for content the
 * mirror does not hold (older than RETENTION_DAYS, newer than the last ingest pass, or a reply).
 * Null when it does not exist. Throws when HafSQL fails; the caller decides what the page shows.
 */
export async function chainContentByKey(author: string, permlink: string): Promise<ChainContent | null> {
  const [row] = await hafsql.query<HafsqlLookupRow>(
    `SELECT ${CONTENT_COLUMNS}, c.root_author, c.root_permlink, hp.children, ${HIVEMIND_POST_COLUMNS},
            ${authorStandingColumns("ha", "$3::text[]")}
     FROM hafsql.comments_table c
     LEFT JOIN hivemind_app.hive_accounts_view ha ON ha.name = c.author
     ${hivemindPostJoins("c", "ha")}
     WHERE c.author = $1 AND c.permlink = $2`,
    [author, permlink, SHARED_MUTE_LISTS],
    { timeoutMs: LOOKUP_TIMEOUT_MS, maxAttempts: 2 },
  );
  if (!row) return null;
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
  };
}

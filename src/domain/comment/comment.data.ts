import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import { routes } from "@/config/routes";
import {
  contentKey,
  contentKindOf,
  displayedEditTime,
  payoutDisplay,
  replyFingerprint,
  SHARED_MUTE_LISTS,
  SNAP_CONTAINERS,
  toMilliHbd,
  visibilityOf,
  wordCount,
} from "@/domain/content/content";
import {
  authorStandingColumns,
  HIVEMIND_POST_COLUMNS,
  hivemindPostJoins,
  moderationOfFacts,
  type AuthorStandingFacts,
  type HivemindPostFacts,
} from "@/domain/content/moderation.data";
import { bridgeEditedAt, bridgeModerationFacts, bridgePayout, bridgeSourceId, readBridgeDiscussion, readBridgePost, type BridgePost } from "@/domain/content/bridge.data";
import { getContentRenderer } from "@/domain/content/content-render";
import { isAccountName, isPermlink } from "@/domain/content/hive-identifiers";
import {
  AUTOMATED_ACCOUNT_OVERRIDES,
  AUTOMATED_REPLIER,
  automatedSource,
  SUBSTANTIVE_REPLY_WORDS,
  type AutomatedSource,
  type ReplierEvidence,
} from "@/domain/feed/feed";
import {
  commentsBackfillStart,
  bulkUpsert,
  commitPage,
  finishRun,
  inTransaction,
  meteredHafsql,
  pauseBetweenPages,
  reanchorIfRenumbered,
  readStreamState,
  type BulkWrite,
} from "@/domain/ingest/ingest.data";
import { emptyQueryStats, REPLY_RETENTION_DAYS, type StreamResult } from "@/domain/ingest/ingest";
import { likeCounts } from "@/domain/like/like.data";
import { shortenOnFallback } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { hafsql, hafsqlOutageOf, readWithFallback, type Sourced } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import { canDeleteComment, type CommentSource } from "./comment-operation";
import {
  buildCommentTree,
  COMMENT_FETCH_LIMIT,
  COMMENT_MAX_DEPTH,
  COMMENT_PAGE_BUDGET,
  COMMENT_PAGE_THREADS,
  COMMENT_THREAD_BUDGET,
  pageOfThreads,
  sortCommentTree,
  type Comment,
  type CommentPage,
  type CommentSort,
} from "./comment";

/**
 * Replies (Hive comments that are neither posts nor snaps), mirrored into our `reply` table for
 * reply counting and the automated-replier detector (docs/INGEST.md). Bodies are read once, turned
 * into a fingerprint and a word count, and not stored.
 */

/** Replies per page. Bodies average about 600 characters, so a page is under 1 MB. */
const REPLY_PAGE_SIZE = 1_000;
const HAFSQL_TIMEOUT_MS = 30_000;

interface HafsqlReplyRow {
  id: number;
  author: string;
  permlink: string;
  parent_author: string;
  parent_permlink: string;
  root_author: string;
  root_permlink: string;
  body: string | null;
  created: Date;
}

export interface ReplyRecord {
  sourceId: number;
  author: string;
  permlink: string;
  parentAuthor: string;
  parentPermlink: string;
  rootAuthor: string;
  rootPermlink: string;
  fingerprint: string;
  wordCount: number;
  createdAt: Date;
}

/**
 * The ONE place a HafSQL comment row becomes a stored reply. Null for a post or a snap (those are
 * `content`). Add a reply field or rule here and nowhere else.
 */
export function toReplyRecord(row: HafsqlReplyRow): ReplyRecord | null {
  if (row.parent_author === "" || contentKindOf(row.parent_author) !== null) return null;
  const body = row.body ?? "";
  return {
    sourceId: row.id,
    author: row.author,
    permlink: row.permlink,
    parentAuthor: row.parent_author,
    parentPermlink: row.parent_permlink,
    rootAuthor: row.root_author,
    rootPermlink: row.root_permlink,
    fingerprint: replyFingerprint(body),
    wordCount: wordCount(body),
    createdAt: row.created,
  };
}

const REPLY_WRITE: BulkWrite = {
  table: "reply",
  key: ["source_id"],
  columns: [
    { name: "source_id", type: "integer" },
    { name: "author", type: "text" },
    { name: "permlink", type: "text" },
    { name: "parent_author", type: "text" },
    { name: "parent_permlink", type: "text" },
    { name: "root_author", type: "text" },
    { name: "root_permlink", type: "text" },
    { name: "fingerprint", type: "text" },
    { name: "word_count", type: "integer" },
    { name: "created_at", type: "timestamptz" },
  ],
};

/**
 * A reply: not a root post and not a snap. The SQL side of `contentKindOf(parent) === null`, with
 * `$2` = SNAP_CONTAINERS; `toReplyRecord` checks again with `contentKindOf` itself.
 */
const IS_REPLY = "c.parent_author <> '' AND c.parent_author <> ALL($2::text[])";

const toReplyColumns = (record: ReplyRecord) => ({
  source_id: record.sourceId,
  author: record.author,
  permlink: record.permlink,
  parent_author: record.parentAuthor,
  parent_permlink: record.parentPermlink,
  root_author: record.rootAuthor,
  root_permlink: record.rootPermlink,
  fingerprint: record.fingerprint,
  word_count: record.wordCount,
  created_at: record.createdAt,
});

/**
 * New replies in HafSQL id order from the stored cursor, a page and its cursor per transaction,
 * then deletes replies older than REPLY_RETENTION_DAYS. The first run, and a run after the stream
 * stood still longer than the retention, starts BACKFILL_DAYS back.
 */
export async function ingestReplies(): Promise<StreamResult> {
  const stats = emptyQueryStats();
  const query = meteredHafsql(stats);
  const started = performance.now();
  const state = await readStreamState("replies");

  const stale =
    state.completedAt === null || Date.now() - state.completedAt.getTime() > REPLY_RETENTION_DAYS * 86_400_000;
  let stored = state.cursor;
  let cursor = stored !== null && !stale ? stored : await commentsBackfillStart(query);
  let read = 0;
  let written = 0;
  let pages = 0;
  const renumbering: Record<string, number> = {};
  for (;;) {
    const rows = await query<HafsqlReplyRow>(
      `SELECT c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.root_author,
              c.root_permlink, c.body, c.created
       FROM hafsql.comments_table c
       WHERE c.id > $1 AND NOT c.deleted AND ${IS_REPLY}
       ORDER BY c.id LIMIT $3`,
      [cursor, SNAP_CONTAINERS, REPLY_PAGE_SIZE],
      { timeoutMs: HAFSQL_TIMEOUT_MS },
    );
    if (rows.length === 0 && pages === 0 && stored !== null && renumbering.renumberedFrom === undefined) {
      // Nothing new at all: make sure the table's ids were not renumbered under the cursor.
      const fix = await reanchorIfRenumbered(query, stored, () => replyRowCreatedAt(Number(stored)));
      if (fix) {
        await commitPage("replies", stored, fix.cursor, async () => 0);
        Object.assign(renumbering, { renumberedFrom: Number(stored), tableMaxId: fix.maxId, reanchoredTo: Number(fix.cursor) });
        stored = fix.cursor;
        cursor = fix.cursor;
        continue;
      }
    }
    const next = rows.length > 0 ? String(rows[rows.length - 1].id) : cursor;
    if (next !== stored) {
      const records = rows.map(toReplyRecord).filter((record) => record !== null);
      written += await commitPage("replies", stored, next, (tx) =>
        bulkUpsert(tx, REPLY_WRITE, records.map(toReplyColumns)),
      );
      stored = next;
    }
    cursor = next;
    read += rows.length;
    pages += 1;
    if (rows.length < REPLY_PAGE_SIZE) break;
    await pauseBetweenPages();
  }

  const cutoff = new Date(Date.now() - REPLY_RETENTION_DAYS * 86_400_000);
  const { count: pruned } = await getDb().reply.deleteMany({ where: { createdAt: { lt: cutoff } } });
  // A re-read after renumbering stores the overlap's replies again under their new ids: keep one row per reply.
  if (renumbering.renumberedFrom !== undefined) renumbering.duplicatesRemoved = await removeDuplicateReplies();

  const durationMs = Math.round(performance.now() - started);
  await finishRun("replies", { completed: true, count: written, durationMs });
  return { stream: "replies", read, written, details: { pages, pruned, ...renumbering }, hafsql: stats };
}

/** When the stored reply with HafSQL id `sourceId` (the stream's last row) was created; else the newest stored reply. */
async function replyRowCreatedAt(sourceId: number): Promise<Date | null> {
  const row = await getDb().reply.findUnique({ where: { sourceId }, select: { createdAt: true } });
  if (row) return row.createdAt;
  const newest = await getDb().reply.aggregate({ _max: { createdAt: true } });
  return newest._max.createdAt;
}

/**
 * Deletes the second row of a reply stored twice under two HafSQL ids (comments_table renumbered;
 * the new ids are the lower ones, so the higher, older-numbering row goes). Run only after a re-anchor.
 */
async function removeDuplicateReplies(): Promise<number> {
  return getDb().$executeRaw`
    DELETE FROM reply a USING reply b
    WHERE a.author = b.author AND a.permlink = b.permlink AND a.source_id > b.source_id`;
}

// ---------------------------------------------------------------------------------------------
// Automated repliers

interface EvidenceRow {
  account: string;
  replies: number;
  roots: number;
  templates: number;
  top_template: string;
  top_template_count: number;
}

/**
 * Reply evidence per account over the last AUTOMATED_REPLIER.windowDays of our reply mirror, for
 * accounts with at least `minReplies` replies. Replies in the account's own threads are left out:
 * an author answering under their own post is never counted as a replier anyway.
 */
async function replierEvidence(): Promise<EvidenceRow[]> {
  const since = new Date(Date.now() - AUTOMATED_REPLIER.windowDays * 86_400_000);
  return getDb().$queryRaw<EvidenceRow[]>`
    WITH r AS (
      SELECT author, root_author, root_permlink, fingerprint FROM reply
      WHERE created_at > ${since} AND author <> root_author
    ), per_account AS (
      SELECT author, count(*)::int AS replies,
             count(DISTINCT (root_author, root_permlink))::int AS roots,
             count(DISTINCT fingerprint)::int AS templates
      FROM r GROUP BY author HAVING count(*) >= ${AUTOMATED_REPLIER.minReplies}
    ), top AS (
      SELECT DISTINCT ON (author) author, fingerprint, count(*)::int AS n
      FROM r WHERE author IN (SELECT author FROM per_account)
      GROUP BY author, fingerprint ORDER BY author, n DESC, fingerprint
    )
    SELECT a.author AS account, a.replies, a.roots, a.templates,
           t.fingerprint AS top_template, t.n AS top_template_count
    FROM per_account a JOIN top t USING (author)`;
}

const AUTOMATED_WRITE: BulkWrite = {
  table: "automated_account",
  key: ["account"],
  touch: "updated_at",
  columns: [
    { name: "account", type: "text" },
    { name: "source", type: "text" },
    { name: "replies", type: "integer" },
    { name: "roots", type: "integer" },
    { name: "templates", type: "integer" },
    { name: "top_template", type: "text" },
    { name: "top_template_count", type: "integer" },
  ],
};

/** A row of automated_account; evidence is null for a manual entry with too few replies. */
type AutomatedRow = { [K in keyof EvidenceRow]: K extends "account" ? string : EvidenceRow[K] | null } & {
  source: AutomatedSource;
};

const toEvidence = (row: EvidenceRow): ReplierEvidence => ({
  replies: row.replies,
  roots: row.roots,
  templates: row.templates,
  topTemplateCount: row.top_template_count,
});

/**
 * Rewrites `automated_account` from the reply mirror: every account the rule (`automatedSource`)
 * finds automated, plus the manual overrides; accounts no longer automated are removed. No HafSQL.
 */
export async function detectAutomatedAccounts(): Promise<StreamResult> {
  const started = performance.now();
  const evidence = await replierEvidence();
  const rows: AutomatedRow[] = evidence.flatMap((row) => {
    const source = automatedSource(row.account, toEvidence(row));
    return source === null ? [] : [{ ...row, source }];
  });
  const measured = new Set(evidence.map(({ account }) => account));
  for (const account of AUTOMATED_ACCOUNT_OVERRIDES.automated) {
    if (measured.has(account)) continue;
    rows.push({ account, source: "manual", replies: null, roots: null, templates: null, top_template: null, top_template_count: null });
  }
  const keep = rows.map(({ account }) => account);
  const written = await inTransaction(async (tx) => {
    const { count: removed } = await tx.automatedAccount.deleteMany({ where: { account: { notIn: keep } } });
    return removed + (await bulkUpsert(tx, AUTOMATED_WRITE, rows));
  });
  const durationMs = Math.round(performance.now() - started);
  await finishRun("automated", { completed: true, count: written, durationMs });
  return {
    stream: "automated",
    read: evidence.length,
    written,
    details: { automated: rows.length },
    hafsql: emptyQueryStats(),
  };
}

// ---------------------------------------------------------------------------------------------
// Reply stats for the refresh stream

export interface ReplyStats {
  humanRepliers: number;
  engagedRepliers: number;
  humanReplies: number;
  oneLinerReplies: number;
}

interface ReplyStatsRow {
  author: string;
  permlink: string;
  human_repliers: number;
  engaged_repliers: number;
  human_replies: number;
  one_liner_replies: number;
}

const STATS_COLUMNS = Prisma.sql`count(DISTINCT r.author)::int AS human_repliers,
  (count(DISTINCT r.author) FILTER (WHERE r.word_count >= ${SUBSTANTIVE_REPLY_WORDS}))::int AS engaged_repliers,
  count(*)::int AS human_replies,
  (count(*) FILTER (WHERE r.word_count < ${SUBSTANTIVE_REPLY_WORDS}))::int AS one_liner_replies`;
/** Which of these accounts are in `automated_account` (one query by its primary key; none asked, none read). */
export async function automatedAccounts(names: readonly string[]): Promise<Set<string>> {
  if (names.length === 0) return new Set();
  const rows = await getDb().automatedAccount.findMany({ where: { account: { in: [...names] } }, select: { account: true } });
  return new Set(rows.map(({ account }) => account));
}

const NOT_AUTOMATED = Prisma.sql`NOT EXISTS (SELECT 1 FROM automated_account a WHERE a.account = r.author)`;

const toReplyStats = (rows: readonly ReplyStatsRow[]) =>
  new Map(
    rows.map((row) => [
      contentKey(row.author, row.permlink),
      {
        humanRepliers: row.human_repliers,
        engagedRepliers: row.engaged_repliers,
        humanReplies: row.human_replies,
        oneLinerReplies: row.one_liner_replies,
      },
    ]),
  );

/**
 * Human reply stats from our reply mirror, keyed with `contentKey`: per thread root for posts
 * (every depth), per direct parent for snaps (a snap's root is the container). Human = not the
 * post's author and not an automated account; a reply under SUBSTANTIVE_REPLY_WORDS words is a
 * one-liner. No HafSQL.
 */
export async function humanReplyStats(): Promise<{ byRoot: Map<string, ReplyStats>; bySnap: Map<string, ReplyStats> }> {
  const [roots, snaps] = await Promise.all([
    getDb().$queryRaw<ReplyStatsRow[]>`
      SELECT r.root_author AS author, r.root_permlink AS permlink, ${STATS_COLUMNS}
      FROM reply r
      WHERE r.author <> r.root_author AND ${NOT_AUTOMATED}
      GROUP BY 1, 2`,
    getDb().$queryRaw<ReplyStatsRow[]>`
      SELECT r.parent_author AS author, r.parent_permlink AS permlink, ${STATS_COLUMNS}
      FROM reply r
      JOIN content s ON s.kind = 'SNAP' AND s.author = r.parent_author AND s.permlink = r.parent_permlink
      WHERE r.author <> r.parent_author AND ${NOT_AUTOMATED}
      GROUP BY 1, 2`,
  ]);
  return { byRoot: toReplyStats(roots), bySnap: toReplyStats(snaps) };
}

// ---------------------------------------------------------------------------------------------
// Threads for pages: read live from HafSQL (the mirror keeps replies without bodies).

/**
 * Thread cache lifetimes: revalidate 1 min, so a popular post costs the shared node at most one
 * tree query a minute however many people read it, and a new reply shows within about a minute;
 * expire 10 min, so idle threads leave memory; stale 30 s for the client router. The tree (with
 * every body rendered) is the cached unit; sorting and paging it per request is cheap.
 */
const COMMENTS_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 600 } as const;
/** Tag for on-demand invalidation of one thread (e.g. after a reply is posted here). */
export const commentsCacheTag = (author: string, permlink: string) => `comments:${author}/${permlink}`;
/**
 * Marks the cached threads under these anchors (the post, and the comment replied to, whose own
 * page has its own tree) stale after a reply, edit or deletion made here. Stale-while-revalidate,
 * not an immediate expiry: the chain needs a few seconds before HafSQL has the comment, and an
 * immediate refetch would cache the thread without it for a minute. The author's browser keeps
 * the new comment shown (pending) until the tree has it. Server Actions only.
 */
export function invalidateCommentThreads(anchors: readonly { author: string; permlink: string }[]): void {
  for (const { author, permlink } of anchors) revalidateTag(commentsCacheTag(author, permlink), "max");
}
/** The walk never goes deeper than this many levels below the anchor (a guard; real threads are shallower). */
const WALK_MAX_LEVELS = 50;
/** A page waits at most this long for a thread; then it shows the error state with a retry. */
const THREAD_TIMEOUT_MS = 8_000;

/** A thread row: comments_table, hivemind's flags and depth, and the author's standing. */
interface HafsqlThreadRow extends HivemindPostFacts, AuthorStandingFacts {
  id: number;
  author: string;
  permlink: string;
  parent_author: string;
  parent_permlink: string;
  /** Levels below the anchor: 0 is the anchor itself. */
  level: number;
  /** Null for the anchor when it is the root post (its body is not needed). */
  body: string | null;
  created: Date;
  last_edited: Date | null;
  pending_payout_value: string | null;
  payout: string | null;
  /** hivemind's depth in the discussion (1 = a reply to the post) and reply count; null when not indexed yet. */
  depth: number | null;
  children: number | null;
  /** hivemind's net rshares (`hive_posts.vote_rshares`, the sum of all votes' rshares; checked 2026-12-22), as text. */
  net_rshares: string | null;
}

/**
 * The anchor (a post or a comment) and the replies under it, breadth first, at most
 * COMMENT_FETCH_LIMIT. A recursive walk down the (parent_author, parent_permlink) index, not the
 * (root_author, root_permlink) one: the root index has no order, so a LIMIT on it still reads and
 * sorts the whole thread (a 479,146-reply thread hit the 30 s timeout), while the walk stops as soon
 * as it has enough rows (that thread: 0.17 s for 1,000) and never returns a reply without its
 * parent. hivemind's flags and the authors' standing come through unique indexes in the same query
 * (1,000 rows: 16-21 ms warm, 0.66 s cold on the node; 0.9-1.3 s with bodies over the wire). Measured 2026-12-20, docs/HAFSQL_NOTES.md §5.
 */
const THREAD_SQL = `
WITH RECURSIVE t AS (
  SELECT c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.deleted, 0 AS level
  FROM hafsql.comments_table c WHERE c.author = $1 AND c.permlink = $2
  UNION ALL
  SELECT c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.deleted, t.level + 1
  FROM t JOIN hafsql.comments_table c ON c.parent_author = t.author AND c.parent_permlink = t.permlink
  WHERE NOT t.deleted AND t.level < $4
), page AS (
  SELECT * FROM t WHERE NOT deleted LIMIT $5
), authors AS (
  SELECT ha.id, ha.name, ${authorStandingColumns("ha", "$3::text[]")}
  FROM hivemind_app.hive_accounts_view ha WHERE ha.name IN (SELECT DISTINCT author FROM page)
)
SELECT p.id, p.author, p.permlink, p.parent_author, p.parent_permlink, p.level,
  CASE WHEN p.level = 0 AND p.parent_author = '' THEN NULL ELSE c.body END AS body,
  c.created, c.last_edited, c.pending_payout_value, c.payout,
  hp.depth, hp.children, hp.vote_rshares::text AS net_rshares, ${HIVEMIND_POST_COLUMNS}, ha.is_grayed, ha.listed
FROM page p
JOIN hafsql.comments_table c ON c.id = p.id
LEFT JOIN authors ha ON ha.name = p.author
${hivemindPostJoins("p", "ha")}`;

/** What a thread's mapper needs besides the row. */
interface ThreadContext {
  asOf: Date;
  render: (body: string) => string;
  automated: ReadonlySet<string>;
  likes: ReadonlyMap<string, number>;
}

/** The ONE place a HafSQL thread row becomes a Comment. Add a comment field or rule here and nowhere else. */
export function toComment(row: HafsqlThreadRow, { asOf, render, automated, likes }: ThreadContext): Comment {
  const key = contentKey(row.author, row.permlink);
  const replyCount = row.children ?? 0;
  const payout = payoutDisplay(
    {
      createdAt: row.created,
      pendingPayoutHbd: toMilliHbd(row.pending_payout_value),
      payoutHbd: toMilliHbd(row.payout),
    },
    asOf,
  );
  return {
    key,
    parentKey: contentKey(row.parent_author, row.parent_permlink),
    author: toUserRef(row.author),
    permlink: row.permlink,
    url: routes.post(row.author, row.permlink),
    bodyHtml: render(row.body ?? ""),
    createdAt: row.created.toISOString(),
    editedAt: displayedEditTime(row.created, row.last_edited),
    depth: row.depth ?? row.level,
    replyCount,
    likeCount: likes.get(key) ?? 0,
    payout,
    visibility: visibilityOf(moderationOfFacts(row, row), false),
    automated: automated.has(row.author),
    canDelete: canDeleteComment({ replyCount, netRshares: Number(row.net_rshares ?? 0), paidOut: payout.paidOut }),
  };
}

/** A thread as cached: flat comments, and what a page needs to build and label it. */
interface CommentTree {
  comments: Comment[];
  /** The key the top-level comments reply to. */
  rootKey: string;
  total: number;
  loaded: number;
  parentUrl: string | null;
  asOf: string;
  /** Not every reply could be read: the thread is larger than the Hive API fallback reads, or neither source answered. */
  degraded?: true;
}

/**
 * One page of the thread under a post or a comment (its own page: the comment and its replies), in
 * `sort` order from top-level comment `offset`. Null when the post or comment does not exist.
 * Read live from HafSQL, else from the Hive API (`bridgeThread`), the tree cached across requests
 * (COMMENTS_CACHE_LIFE, shorter for a fallback read). When neither may or can answer it is an empty
 * thread marked degraded (the shared notice), cached briefly; other errors reach the page's error boundary.
 */
export async function getComments(
  author: string,
  permlink: string,
  sort: CommentSort,
  offset = 0,
): Promise<CommentPage | null> {
  await connection();
  if (!isAccountName(author) || !isPermlink(permlink)) return null;
  const tree = await cachedCommentTree(author, permlink);
  if (tree === null) return null;
  const { roots } = buildCommentTree(tree.comments, tree.rootKey);
  const page = pageOfThreads(sortCommentTree(roots, sort), {
    offset,
    threads: COMMENT_PAGE_THREADS,
    budget: COMMENT_PAGE_BUDGET,
    threadBudget: COMMENT_THREAD_BUDGET,
    maxDepth: COMMENT_MAX_DEPTH,
  });
  return {
    ...page,
    parentKey: tree.rootKey,
    total: tree.total,
    loaded: tree.loaded,
    parentUrl: tree.parentUrl,
    asOf: tree.asOf,
    ...(tree.degraded ? { degraded: true } : {}),
  };
}

/** The thread's rows, from either source; `degraded` when the fallback could read only the anchor. */
interface ThreadRead {
  rows: HafsqlThreadRow[];
  degraded: boolean;
}

/**
 * A bridge post (the Hive API fallback) as the thread row HafSQL would give, so `toComment` maps
 * both. `level` is counted from the anchor by the caller.
 */
export function bridgeThreadRow(post: BridgePost, level: number): HafsqlThreadRow {
  const parentAuthor = post.parent_author ?? "";
  return {
    id: bridgeSourceId(post.author, post.permlink),
    author: post.author,
    permlink: post.permlink,
    parent_author: parentAuthor,
    parent_permlink: post.parent_permlink ?? post.category,
    level,
    body: level === 0 && parentAuthor === "" ? null : post.body,
    created: post.created,
    last_edited: bridgeEditedAt(post),
    ...bridgePayout(post),
    depth: post.depth,
    children: post.children,
    net_rshares: post.net_rshares,
    ...bridgeModerationFacts(post),
  };
}

/**
 * The thread under `author/permlink` from the Hive API, in the walk's order (breadth first, at
 * most COMMENT_FETCH_LIMIT + 1 rows, WALK_MAX_LEVELS deep), as HafSQL's walk gives it. The anchor
 * first (`bridge.get_post`, which also says how many replies there are); then the discussion
 * (`bridge.get_discussion`, which returns every reply with no limit), only when the thread is no
 * larger than what we read from HafSQL: a bigger one is degraded to the anchor alone, so a public
 * node is never asked for a huge thread.
 */
export async function bridgeThread(author: string, permlink: string): Promise<ThreadRead> {
  const anchor = await readBridgePost(author, permlink);
  if (!anchor) return { rows: [], degraded: false };
  if (anchor.children > COMMENT_FETCH_LIMIT) return { rows: [bridgeThreadRow(anchor, 0)], degraded: true };
  const posts = anchor.children === 0 ? {} : ((await readBridgeDiscussion(author, permlink)) ?? {});
  const byParent = new Map<string, BridgePost[]>();
  for (const post of Object.values(posts)) {
    const parent = contentKey(post.parent_author ?? "", post.parent_permlink ?? "");
    byParent.set(parent, [...(byParent.get(parent) ?? []), post]);
  }
  const rows = [bridgeThreadRow(anchor, 0)];
  for (let index = 0; index < rows.length && rows.length <= COMMENT_FETCH_LIMIT; index++) {
    const { author: parentAuthor, permlink: parentPermlink, level } = rows[index];
    if (level >= WALK_MAX_LEVELS) continue;
    const children = (byParent.get(contentKey(parentAuthor, parentPermlink)) ?? []).sort((a, b) => a.created.getTime() - b.created.getTime());
    for (const child of children) rows.push(bridgeThreadRow(child, level + 1));
  }
  return { rows: rows.slice(0, COMMENT_FETCH_LIMIT + 1), degraded: false };
}

/** The thread's rows from HafSQL, else from the Hive API (`bridgeThread`). */
function readThread(author: string, permlink: string): Promise<Sourced<ThreadRead>> {
  return readWithFallback<ThreadRead>({
    name: "comment.thread",
    budget: "thread",
    primary: async () => ({
      rows: await hafsql.query<HafsqlThreadRow>(
        THREAD_SQL,
        [author, permlink, SHARED_MUTE_LISTS, WALK_MAX_LEVELS, COMMENT_FETCH_LIMIT + 1],
        { timeoutMs: THREAD_TIMEOUT_MS, maxAttempts: 2 },
      ),
      degraded: false,
    }),
    fallback: () => bridgeThread(author, permlink),
    // A comment published a moment ago: its own page asks for its thread before HafSQL has it.
    isMiss: (read) => read.rows.length === 0,
  });
}

async function cachedCommentTree(author: string, permlink: string): Promise<CommentTree | null> {
  "use cache";
  cacheLife(COMMENTS_CACHE_LIFE);
  cacheTag("comments", commentsCacheTag(author, permlink));
  const asOf = new Date();
  let read: Sourced<ThreadRead>;
  try {
    read = await readThread(author, permlink);
  } catch (error) {
    if (hafsqlOutageOf(error) === null) throw error;
    // HafSQL could not or may not answer (an anonymous request) and the Hive API failed too: an
    // empty thread marked degraded (the shared notice), cached briefly, instead of an error in the
    // page. The fallback reader has logged it, one line a minute.
    shortenOnFallback("fallback");
    return { comments: [], rootKey: contentKey(author, permlink), total: 0, loaded: 0, parentUrl: null, asOf: asOf.toISOString(), degraded: true };
  }
  const {
    value: { rows, degraded },
    source,
  } = read;
  shortenOnFallback(source);
  const anchor = rows.find(({ level }) => level === 0);
  if (!anchor) return null;
  // A post or a snap is the thread's root: its replies are the thread (a snap's own root is its container).
  const isPost = contentKindOf(anchor.parent_author) !== null;
  const shown = isPost ? rows.filter(({ level }) => level > 0) : rows;
  const authors = [...new Set(shown.map(({ author: name }) => name))];
  const [render, automated, likes] = await Promise.all([
    getContentRenderer("comment"),
    automatedAccounts(authors),
    likeCounts(shown),
  ]);
  const context: ThreadContext = { asOf, render, automated, likes };
  return {
    comments: shown.map((row) => toComment(row, context)),
    rootKey: isPost ? contentKey(anchor.author, anchor.permlink) : contentKey(anchor.parent_author, anchor.parent_permlink),
    total: anchor.children ?? rows.length - 1,
    loaded: rows.length - 1,
    parentUrl: !isPost && (anchor.depth ?? 0) > 1 ? routes.post(anchor.parent_author, anchor.parent_permlink) : null,
    asOf: asOf.toISOString(),
    ...(degraded ? { degraded: true } : {}),
  };
}

const contentSourceSchema = z.object({
  author: z.string(),
  permlink: z.string(),
  parent_author: z.string(),
  parent_permlink: z.string(),
  body: z.string(),
  json_metadata: z.string(),
});

/**
 * One of the author's own replies or snaps as Edit opens it (`CommentSource`: parent, markdown and
 * raw metadata), read from a Hive API node (fresh right after an edit, which HafSQL may not have
 * yet). Null when it does not exist or is a root post (edited in the post composer).
 */
export async function getCommentSource(author: string, permlink: string): Promise<CommentSource | null> {
  if (!isAccountName(author) || !isPermlink(permlink)) return null;
  const content = await hiveRpc.call("condenser_api.get_content", [author, permlink], contentSourceSchema, { timeoutMs: 6_000 });
  if (content.author !== author || content.permlink !== permlink || content.parent_author === "") return null;
  return { parentAuthor: content.parent_author, parentPermlink: content.parent_permlink, body: content.body, metadata: content.json_metadata };
}

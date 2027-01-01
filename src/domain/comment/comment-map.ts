import { routes } from "@/config/routes";
import { contentKey, contentKindOf, displayedEditTime, payoutDisplay, toMilliHbd, visibilityOf } from "@/domain/content/content";
import { bridgeEditedAt, bridgeModerationFacts, bridgePayout, bridgeSourceId, type BridgePost } from "@/domain/content/bridge";
import { moderationOfFacts, type AuthorStandingFacts, type HivemindPostFacts } from "@/domain/content/moderation";
import { toUserRef } from "@/domain/user/user";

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
import { canDeleteComment } from "./comment-operation";

/**
 * A comment thread as rows (HafSQL's walk, or a bridge discussion as the same rows) and the ONE
 * mappers to the thread's DTOs: `toComment`, the tree, a page of it. Pure: the DAL (comment.data.ts)
 * and the browser's chain reads (src/client-chain) share them.
 */

/** The walk never goes deeper than this many levels below the anchor (a guard; real threads are shallower). */
export const WALK_MAX_LEVELS = 50;


/** A thread row: comments_table, hivemind's flags and depth, and the author's standing. */
export interface HafsqlThreadRow extends HivemindPostFacts, AuthorStandingFacts {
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

/** What a thread's mapper needs besides the row. */
export interface ThreadContext {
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
export interface CommentTree {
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

/** The thread's rows, from either source; `degraded` when the fallback could read only the anchor. */
export interface ThreadRead {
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

/** Whether the discussion under a bridge anchor must be read: it has replies, and no more than a HafSQL read would give. */
export const bridgeThreadNeedsDiscussion = (anchor: BridgePost): boolean => anchor.children > 0 && anchor.children <= COMMENT_FETCH_LIMIT;

/**
 * The thread under a bridge anchor, from its discussion (`bridge.get_discussion`, every reply keyed
 * `author/permlink`), in the HafSQL walk's order: breadth first, at most COMMENT_FETCH_LIMIT + 1 rows,
 * WALK_MAX_LEVELS deep. A thread larger than that is degraded to the anchor alone (a public node is
 * never asked for it: `bridgeThreadNeedsDiscussion`).
 */
export function bridgeThreadRead(anchor: BridgePost, posts: Readonly<Record<string, BridgePost>>): ThreadRead {
  if (anchor.children > COMMENT_FETCH_LIMIT) return { rows: [bridgeThreadRow(anchor, 0)], degraded: true };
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

/**
 * The rows a thread shows, or null when the anchor is missing: a post or a snap is the thread's root,
 * so its replies are the thread (a snap's own root is its container); a comment's page shows it too.
 */
export function shownThreadRows(rows: readonly HafsqlThreadRow[]): HafsqlThreadRow[] | null {
  const anchor = rows.find(({ level }) => level === 0);
  if (!anchor) return null;
  return contentKindOf(anchor.parent_author) !== null ? rows.filter(({ level }) => level > 0) : [...rows];
}

/** The ONE place a thread read becomes the cached tree. Null when the anchor is missing. */
export function commentTreeOf({ rows, degraded }: ThreadRead, context: ThreadContext): CommentTree | null {
  const anchor = rows.find(({ level }) => level === 0);
  const shown = shownThreadRows(rows);
  if (!anchor || !shown) return null;
  const isPost = contentKindOf(anchor.parent_author) !== null;
  return {
    comments: shown.map((row) => toComment(row, context)),
    rootKey: isPost ? contentKey(anchor.author, anchor.permlink) : contentKey(anchor.parent_author, anchor.parent_permlink),
    total: anchor.children ?? rows.length - 1,
    loaded: rows.length - 1,
    parentUrl: !isPost && (anchor.depth ?? 0) > 1 ? routes.post(anchor.parent_author, anchor.parent_permlink) : null,
    asOf: context.asOf.toISOString(),
    ...(degraded ? { degraded: true } : {}),
  };
}

/** One page of a tree's threads in `sort` order from top-level comment `offset`. */
export function commentPageOf(tree: CommentTree, sort: CommentSort, offset = 0): CommentPage {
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

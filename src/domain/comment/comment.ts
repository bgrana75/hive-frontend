import type { ContentVisibility, PayoutDisplay } from "@/domain/content/content";
import type { UserRef } from "@/domain/user/user";
import type { Degradable } from "@/domain/source/source";

/**
 * Comments (replies in a post's thread): the DTOs a thread receives, its sort orders, and the pure
 * tree logic (build, sort, page). Runs on the server and in the browser. The DAL is
 * `comment.data.ts`.
 */

/**
 * Comment sort orders, as in the URL (`?sort=new`); the first is the default. No likes exist yet
 * and votes or payout never rank anything (CLAUDE.md §6), so "Top" is the comments that started
 * the most discussion: human replies under them (not the comment's own author, not automated).
 */
export const COMMENT_SORTS = ["top", "new", "old"] as const;
export type CommentSort = (typeof COMMENT_SORTS)[number];

export const isCommentSort = (value: unknown): value is CommentSort =>
  typeof value === "string" && (COMMENT_SORTS as readonly string[]).includes(value);

/** A sort from an untrusted value (a search param); anything unknown is the default. */
export const parseCommentSort = (value: unknown): CommentSort => (isCommentSort(value) ? value : COMMENT_SORTS[0]);

/**
 * Limits that keep the shared HafSQL node and the page healthy (measured 2026-12-20; see
 * docs/HAFSQL_NOTES.md §5):
 * - COMMENT_FETCH_LIMIT replies are read per thread, breadth first (every direct reply before any
 *   reply-to-a-reply), so a cut never leaves an orphan. 1,000 rows: ~0.1 s on the node, ~1 s with
 *   bodies over the wire. The largest real thread seen had 479,146 replies.
 * - A page shows COMMENT_PAGE_THREADS top-level comments, at most COMMENT_PAGE_BUDGET comments in
 *   all and COMMENT_THREAD_BUDGET per top-level thread (Reddit-like: many discussions, a few
 *   replies each, the rest one click away); "Load more" fetches the next page from the same
 *   cached tree.
 * - Threads nest COMMENT_MAX_DEPTH levels; deeper replies are behind "Continue this thread" (the
 *   comment's own page).
 */
export const COMMENT_FETCH_LIMIT = 1_000;
export const COMMENT_PAGE_THREADS = 20;
export const COMMENT_PAGE_BUDGET = 80;
export const COMMENT_THREAD_BUDGET = 10;
export const COMMENT_MAX_DEPTH = 6;

/** A comment as a thread shows it. Every derived value is computed once, in the DAL mapper. */
export interface Comment {
  /** `contentKey(author, permlink)`: unique, the list key. */
  key: string;
  /** The key of what it replies to (the post, or another comment). */
  parentKey: string;
  author: UserRef;
  permlink: string;
  /** Its own page (the post page focused on it). */
  url: string;
  /** The body as sanitised HTML, from the one content renderer. */
  bodyHtml: string;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601 when edited after publishing, else null. */
  editedAt: string | null;
  /** Depth in the discussion: 1 = a direct reply to the post. */
  depth: number;
  /** Replies under it at every depth, on chain (may be more than are loaded). */
  replyCount: number;
  likeCount: number;
  payout: PayoutDisplay;
  visibility: ContentVisibility;
  /** Written by an automated account (src/domain/feed/feed.ts): de-emphasised, collapsed by default. */
  automated: boolean;
  /**
   * Whether the chain would let its author delete it now (`canDeleteComment`: no replies, no net
   * positive votes, not paid out). The UI offers Delete to the author only when true.
   */
  canDelete: boolean;
}

/** A comment in a built tree. */
export interface CommentNode extends Comment {
  children: CommentNode[];
  /**
   * Replies under it that are not in `children` (deeper than the page nests, over the page's budget,
   * or not loaded): "Continue this thread" opens `url` to show them.
   */
  moreReplies: number;
  /** Human replies under it, at every loaded depth: the Top sort key. */
  humanReplies: number;
}

/** A page of a thread. `degraded`: the Hive API fallback could not read the replies (src/domain/source). */
export interface CommentPage extends Degradable {
  threads: CommentNode[];
  /**
   * Key of what `threads` reply to: the post, or on a comment's own page that comment's parent
   * (its page shows the comment itself as the one thread). The viewer's new replies to it join
   * `threads`; replies to anything else show under their parent (`visibleChildren`).
   */
  parentKey: string;
  /** Offset of the next page of top-level comments, or null at the end. */
  nextOffset: number | null;
  /** Replies under the post (or the comment in focus) on chain. */
  total: number;
  /** How many of them were loaded (at most COMMENT_FETCH_LIMIT). */
  loaded: number;
  /** For a comment's own page: where its parent comment is, when the parent is not the post. */
  parentUrl: string | null;
  /** ISO time the tree was read at: the reference for time labels and payout state. */
  asOf: string;
}

/**
 * Builds the tree under `rootKey` from a flat list (any order). A comment whose parent is neither
 * `rootKey` nor in the list is an orphan (its parent was deleted or not loaded) and is left out;
 * `orphans` counts them. `humanReplies` is computed here.
 */
export function buildCommentTree(comments: readonly Comment[], rootKey: string): { roots: CommentNode[]; orphans: number } {
  const nodes = new Map<string, CommentNode>(
    comments.map((comment) => [comment.key, { ...comment, children: [], moreReplies: 0, humanReplies: 0 }]),
  );
  const roots: CommentNode[] = [];
  for (const node of nodes.values()) {
    if (node.parentKey === rootKey) roots.push(node);
    else nodes.get(node.parentKey)?.children.push(node);
  }
  // Orphans: whatever is not reachable from the roots (a missing parent, or a cycle in bad data).
  const reachable = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const node = stack.pop() as CommentNode;
    if (reachable.has(node.key)) continue;
    reachable.add(node.key);
    stack.push(...node.children);
  }
  for (const root of roots) countHumanReplies(root);
  return { roots, orphans: nodes.size - reachable.size };
}

/**
 * Sets `humanReplies` on every node of a subtree, bottom-up (iterative): a node's direct replies by
 * other, non-automated accounts, plus their own human replies.
 */
function countHumanReplies(root: CommentNode): void {
  const order: CommentNode[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop() as CommentNode;
    order.push(node);
    stack.push(...node.children);
  }
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const node = order[i];
    node.humanReplies = node.children.reduce(
      (sum, child) => sum + child.humanReplies + (child.automated || child.author.name === node.author.name ? 0 : 1),
      0,
    );
  }
}

/** De-emphasis groups, always in this order whatever the sort: normal, hidden by moderation, automated. */
const group = (node: Comment) => (node.automated ? 2 : node.visibility.hidden ? 1 : 0);

const COMPARE: Readonly<Record<CommentSort, (a: CommentNode, b: CommentNode) => number>> = {
  top: (a, b) => b.humanReplies - a.humanReplies || a.createdAt.localeCompare(b.createdAt),
  new: (a, b) => b.createdAt.localeCompare(a.createdAt),
  old: (a, b) => a.createdAt.localeCompare(b.createdAt),
};

/** The tree with every sibling list in `sort` order, de-emphasised comments last. Returns new arrays. */
export function sortCommentTree(nodes: readonly CommentNode[], sort: CommentSort): CommentNode[] {
  return [...nodes]
    .sort((a, b) => group(a) - group(b) || COMPARE[sort](a, b) || a.key.localeCompare(b.key))
    .map((node) => ({ ...node, children: sortCommentTree(node.children, sort) }));
}

const descendants = (node: CommentNode): number =>
  node.children.reduce((sum, child) => sum + 1 + descendants(child), 0);

/**
 * One page of top-level comments from `offset`: at most `threads` of them and `budget` comments in
 * all, each thread at most `threadBudget` comments (so one huge discussion cannot fill the page) and
 * nested at most `maxDepth` levels. A page always takes at least one thread, so it moves on. What
 * does not fit is cut and counted once, in the `moreReplies` of the deepest comment shown above it
 * (with replies on chain that were never loaded), for "Continue this thread".
 */
export function pageOfThreads(
  roots: readonly CommentNode[],
  {
    offset,
    threads,
    budget,
    threadBudget,
    maxDepth,
  }: { offset: number; threads: number; budget: number; threadBudget: number; maxDepth: number },
): { threads: CommentNode[]; nextOffset: number | null } {
  const page: CommentNode[] = [];
  let left = budget;
  let index = offset;
  while (index < roots.length && page.length < threads && (page.length === 0 || left > 0)) {
    const thread = { count: Math.max(1, Math.min(threadBudget, left)) };
    const before = thread.count;
    page.push(trim(roots[index], maxDepth - 1, thread));
    left -= before - thread.count;
    index += 1;
  }
  return { threads: page, nextOffset: index < roots.length ? index : null };
}

function trim(node: CommentNode, levelsBelow: number, left: { count: number }): CommentNode {
  left.count -= 1;
  const children: CommentNode[] = [];
  if (levelsBelow > 0) {
    for (const child of node.children) {
      if (left.count <= 0) break;
      children.push(trim(child, levelsBelow - 1, left));
    }
  }
  // Each kept child answers for its whole subtree (shown, or behind its own "continue"); the rest is ours.
  const accounted = children.reduce((sum, child) => sum + 1 + repliesUnder(child), 0);
  return { ...node, children, moreReplies: Math.max(0, repliesUnder(node) - accounted) };
}

/** Replies under a comment: on chain, or loaded when hivemind's count lags behind. */
const repliesUnder = (node: CommentNode) => Math.max(node.replyCount, descendants(node));

// ---------------------------------------------------------------------------------------------
// One author's comments (their profile's Comments tab)

/** Where a comment was written: its thread's root post, for the "on <title> by @author" line. */
export interface CommentThreadRef {
  /** The post's title; empty when hivemind has none (the line then says "a post"). */
  title: string;
  author: UserRef;
}

/**
 * A comment in an author's list: its body and actions, and the thread it belongs to. Built by the
 * one mapper `toAuthorComment` in comment.data.ts.
 */
export interface AuthorComment {
  /** `contentKey(author, permlink)`: the list key. */
  key: string;
  author: UserRef;
  permlink: string;
  /** Its own page (the post page focused on it): the thread. */
  url: string;
  bodyHtml: string;
  /** ISO 8601. */
  createdAt: string;
  editedAt: string | null;
  replyCount: number;
  likeCount: number;
  payout: PayoutDisplay;
  visibility: ContentVisibility;
  thread: CommentThreadRef;
}

/** One page of an author's comments, newest first. */
export interface AuthorCommentPage extends Degradable {
  comments: AuthorComment[];
  /** Opaque; pass back for the next page. Null at the end. */
  nextCursor: string | null;
  /** ISO time the page was read at: the reference for time labels and payout state. */
  asOf: string;
}

/** Comments per page of an author's list. */
export const AUTHOR_COMMENT_PAGE_SIZE = 20;

import { routes } from "@/config/routes";
import { contentKey } from "@/domain/content/content";
import { toUserRef } from "@/domain/user/user";

import type { CommentNode } from "./comment";

/**
 * The viewer's own changes to a thread before the (cached) tree shows them, pure so the optimistic
 * states and their rollback are tested without a browser:
 *
 * - added: a new comment shows at once under its parent as "sending", then "sent" (on chain, not
 *   yet in the tree), and goes when the tree contains it (or after PENDING_COMMENT_TTL_MS).
 *   A refused or cancelled broadcast removes it (the composer keeps the text).
 * - edited: the new body shows at once; a failure restores the old one.
 * - deleted: the comment hides at once; a failure brings it back.
 */

export type ChangeStatus = "sending" | "sent";

export interface AddedComment {
  node: CommentNode;
  /** The markdown, shown as plain text until the rendered HTML arrives. */
  body: string;
  status: ChangeStatus;
  /** ms since epoch. */
  at: number;
}

export interface EditedComment {
  body: string;
  /** Rendered HTML of the new body, or null until rendered (plain text meanwhile). */
  bodyHtml: string | null;
  status: ChangeStatus;
}

export interface ThreadChanges {
  added: AddedComment[];
  edited: Record<string, EditedComment>;
  deleted: Record<string, ChangeStatus>;
}

/** A sent comment stays shown this long at most if the tree never contains it (HafSQL lag). */
export const PENDING_COMMENT_TTL_MS = 10 * 60 * 1000;

export const NO_CHANGES: ThreadChanges = { added: [], edited: {}, deleted: {} };

/** The ONE place a just-written comment becomes a CommentNode (before the DAL has it). */
export function pendingCommentNode({
  author,
  permlink,
  parent,
  depth,
  now,
}: {
  author: string;
  permlink: string;
  parent: { author: string; permlink: string };
  depth: number;
  now: Date;
}): CommentNode {
  return {
    key: contentKey(author, permlink),
    parentKey: contentKey(parent.author, parent.permlink),
    author: toUserRef(author),
    permlink,
    url: routes.post(author, permlink),
    bodyHtml: "",
    createdAt: now.toISOString(),
    editedAt: null,
    depth,
    replyCount: 0,
    likeCount: 0,
    payout: { paidOut: false, milliHbd: 0 },
    visibility: { hidden: false, reasons: [] },
    automated: false,
    canDelete: true,
    children: [],
    moreReplies: 0,
    humanReplies: 0,
  };
}

export const addComment = (changes: ThreadChanges, node: CommentNode, body: string, at: number): ThreadChanges => ({
  ...changes,
  added: [...changes.added.filter((entry) => entry.node.key !== node.key), { node, body, status: "sending", at }],
});

const mapAdded = (changes: ThreadChanges, key: string, change: (entry: AddedComment) => AddedComment): ThreadChanges => ({
  ...changes,
  added: changes.added.map((entry) => (entry.node.key === key ? change(entry) : entry)),
});

export const confirmAdded = (changes: ThreadChanges, key: string) => mapAdded(changes, key, (entry) => ({ ...entry, status: "sent" }));
export const renderedAdded = (changes: ThreadChanges, key: string, bodyHtml: string) =>
  mapAdded(changes, key, (entry) => ({ ...entry, node: { ...entry.node, bodyHtml } }));
export const rollBackAdded = (changes: ThreadChanges, key: string): ThreadChanges => ({
  ...changes,
  added: changes.added.filter((entry) => entry.node.key !== key),
});

export const startEdit = (changes: ThreadChanges, key: string, body: string): ThreadChanges => {
  const added = changes.added.find((entry) => entry.node.key === key);
  if (added) return mapAdded(changes, key, (entry) => ({ ...entry, body, node: { ...entry.node, bodyHtml: "" } }));
  return { ...changes, edited: { ...changes.edited, [key]: { body, bodyHtml: null, status: "sending" } } };
};
export const renderedEdit = (changes: ThreadChanges, key: string, bodyHtml: string): ThreadChanges => {
  if (changes.added.some((entry) => entry.node.key === key)) return renderedAdded(changes, key, bodyHtml);
  const edit = changes.edited[key];
  return edit ? { ...changes, edited: { ...changes.edited, [key]: { ...edit, bodyHtml } } } : changes;
};
export const confirmEdit = (changes: ThreadChanges, key: string): ThreadChanges => {
  const edit = changes.edited[key];
  return edit ? { ...changes, edited: { ...changes.edited, [key]: { ...edit, status: "sent" } } } : changes;
};
/** A failed edit: back to `previous` (the state before the edit started). */
export const rollBackEdit = (changes: ThreadChanges, key: string, previous: ThreadChanges): ThreadChanges => {
  const added = previous.added.find((entry) => entry.node.key === key);
  if (added) return mapAdded(changes, key, () => added);
  const edited = { ...changes.edited };
  if (previous.edited[key]) edited[key] = previous.edited[key];
  else delete edited[key];
  return { ...changes, edited };
};

export const startDelete = (changes: ThreadChanges, key: string): ThreadChanges => ({ ...changes, deleted: { ...changes.deleted, [key]: "sending" } });
export const confirmDelete = (changes: ThreadChanges, key: string): ThreadChanges => ({
  ...changes,
  added: changes.added.filter((entry) => entry.node.key !== key),
  deleted: { ...changes.deleted, [key]: "sent" },
});
export const rollBackDelete = (changes: ThreadChanges, key: string): ThreadChanges => {
  const deleted = { ...changes.deleted };
  delete deleted[key];
  return { ...changes, deleted };
};

/** Drops added comments the tree now contains, and sent ones older than the TTL. */
export function pruneAdded(changes: ThreadChanges, loadedKeys: ReadonlySet<string>, now: number): ThreadChanges {
  const added = changes.added.filter((entry) => !loadedKeys.has(entry.node.key) && (entry.status === "sending" || now - entry.at < PENDING_COMMENT_TTL_MS));
  return added.length === changes.added.length ? changes : { ...changes, added };
}

/**
 * The children to show under `parentKey`: the loaded ones with edits applied and deletions
 * removed, then the viewer's new replies that the tree does not contain yet (newest last).
 * A new reply never shows among its own parent's siblings (its parent in this same list): it
 * belongs under that parent, which shows it there. So one reply can never render twice, whatever
 * key a caller passes.
 */
export function visibleChildren(loaded: readonly CommentNode[], parentKey: string, changes: ThreadChanges): CommentNode[] {
  const keys = new Set(loaded.map((node) => node.key));
  const shown = loaded.filter((node) => !changes.deleted[node.key]).map((node) => applyEdit(node, changes));
  const added = changes.added.filter(
    ({ node }) => node.parentKey === parentKey && !keys.has(node.key) && !keys.has(node.parentKey) && !changes.deleted[node.key],
  );
  return [...shown, ...added.map((entry) => entry.node)];
}

function applyEdit(node: CommentNode, changes: ThreadChanges): CommentNode {
  const edit = changes.edited[node.key];
  return edit && edit.bodyHtml !== null ? { ...node, bodyHtml: edit.bodyHtml, editedAt: node.editedAt ?? node.createdAt } : node;
}

/** The status of the viewer's change to `key` (a new comment, an edit or a deletion), if any. */
export function changeOf(changes: ThreadChanges, key: string): { kind: "added" | "edited" | "deleted"; status: ChangeStatus; body?: string } | null {
  const added = changes.added.find((entry) => entry.node.key === key);
  if (added) return { kind: "added", status: added.status, body: added.node.bodyHtml === "" ? added.body : undefined };
  const edit = changes.edited[key];
  if (edit) return { kind: "edited", status: edit.status, body: edit.bodyHtml === null ? edit.body : undefined };
  const deleted = changes.deleted[key];
  return deleted ? { kind: "deleted", status: deleted } : null;
}

/** How many comments the viewer added (not yet in the tree) minus those they deleted: the heading count's change. */
export function countChange(changes: ThreadChanges): number {
  return changes.added.length - Object.keys(changes.deleted).length;
}

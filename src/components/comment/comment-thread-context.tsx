"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { ChainResult, SentTransaction } from "@/chain";
import { usePostingError } from "@/components/content/use-posting-error";
import { MIN_COMMENT_INTERVAL_MS, type CommentOriginal } from "@/domain/comment/comment-operation";
import type { CommentNode } from "@/domain/comment/comment";
import {
  addComment,
  confirmAdded,
  confirmDelete,
  confirmEdit,
  countChange,
  NO_CHANGES,
  PENDING_COMMENT_TTL_MS,
  pendingCommentNode,
  pruneAdded,
  renderedAdded,
  renderedEdit,
  rollBackAdded,
  rollBackDelete,
  rollBackEdit,
  startDelete,
  startEdit,
  type ThreadChanges,
} from "@/domain/comment/comment-edits";
import { contentKey, parseContentKey } from "@/domain/content/content";
import { previewBody } from "@/domain/content/content.actions";
import { replyPermlink } from "@/domain/content/permlink";
import type { Session } from "@/domain/session/session";
import { submitPostingAction } from "@/domain/signing/posting.chain";

/**
 * One discussion's writing state, shared by its composers and comments: the viewer's new replies,
 * edits and deletions shown at once (comment-edits.ts), which reply or edit box is open, and the
 * chain's 3-second spacing between comments. Sent replies survive a reload for a while
 * (sessionStorage) until the cached tree contains them.
 */

type Sender = Pick<Session, "account" | "signing">;
type Target = { author: string; permlink: string };

interface ThreadWriting {
  root: Target;
  changes: ThreadChanges;
  /** Key of the comment whose reply box is open ("root" for the top composer is always open). */
  replyingTo: string | null;
  setReplyingTo: (key: string | null) => void;
  editing: string | null;
  setEditing: (key: string | null) => void;
  reply: (sender: Sender, parent: Target & { depth: number }, body: string) => Promise<ChainResult<SentTransaction>>;
  /** `original` is the version on chain Edit opened (kept metadata; `editedCommentMetadata`). */
  edit: (sender: Sender, comment: CommentNode, body: string, original: CommentOriginal) => Promise<ChainResult<SentTransaction>>;
  remove: (sender: Sender, comment: CommentNode) => Promise<ChainResult<SentTransaction>>;
  /** Forgets new replies the loaded tree now contains. */
  prune: (loadedKeys: ReadonlySet<string>) => void;
}

/** Only what the posting switch needs from the session. */
const asSender = ({ account, signing }: Sender): Sender => ({ account, signing });

const ThreadWritingContext = createContext<ThreadWriting | null>(null);

const storageKey = (root: Target) => `comments:sent:${contentKey(root.author, root.permlink)}`;

function readStored(root: Target): ThreadChanges {
  try {
    const raw = window.sessionStorage.getItem(storageKey(root));
    if (!raw) return NO_CHANGES;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return NO_CHANGES;
    const now = Date.now();
    const added = (parsed as ThreadChanges["added"]).filter((entry) => entry?.status === "sent" && typeof entry.at === "number" && now - entry.at < PENDING_COMMENT_TTL_MS);
    return added.length > 0 ? { ...NO_CHANGES, added } : NO_CHANGES;
  } catch {
    return NO_CHANGES;
  }
}

function writeStored(root: Target, changes: ThreadChanges) {
  try {
    const sent = changes.added.filter((entry) => entry.status === "sent");
    if (sent.length === 0) window.sessionStorage.removeItem(storageKey(root));
    else window.sessionStorage.setItem(storageKey(root), JSON.stringify(sent));
  } catch {
    // Storage blocked: pending replies live only on this page.
  }
}

export type ThreadWritingDeps = {
  send?: typeof submitPostingAction;
  render?: (body: string) => Promise<string | null>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
};

const renderBody = async (body: string) => {
  const result = await previewBody(body);
  return result.success && result.data ? result.data.html : null;
};

export function CommentThreadProvider({ root, children, deps = {} }: { root: Target; children: ReactNode; deps?: ThreadWritingDeps }) {
  const send = deps.send ?? submitPostingAction;
  const render = deps.render ?? renderBody;
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const showError = usePostingError();
  const [changes, setChanges] = useState<ThreadChanges>(NO_CHANGES);
  const latest = useRef(changes);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const lastCommentAt = useRef(0);

  const update = (change: (current: ThreadChanges) => ThreadChanges) => {
    const next = change(latest.current);
    latest.current = next;
    setChanges(next);
    writeStored(root, next);
  };

  // Sent replies from before a reload come back after hydration (the server has no sessionStorage).
  const rootKey = contentKey(root.author, root.permlink);
  useEffect(() => {
    const timer = setTimeout(() => {
      const stored = readStored(parseContentKey(rootKey));
      if (stored === NO_CHANGES || latest.current !== NO_CHANGES) return;
      latest.current = stored;
      setChanges(stored);
    }, 0);
    return () => clearTimeout(timer);
  }, [rootKey]);

  /** Waits out the chain's minimum spacing between comments by one account. */
  const spaced = async () => {
    const gap = lastCommentAt.current + MIN_COMMENT_INTERVAL_MS - now();
    if (gap > 0) await wait(gap);
    lastCommentAt.current = now();
  };

  const value: ThreadWriting = {
    root,
    changes,
    replyingTo,
    setReplyingTo,
    editing,
    setEditing,
    async reply(sender, parent, body) {
      const permlink = replyPermlink(parent.author, new Date(now()));
      const node = pendingCommentNode({ author: sender.account, permlink, parent, depth: parent.depth + 1, now: new Date(now()) });
      update((current) => addComment(current, node, body, now()));
      void render(body).then((html) => html !== null && update((current) => renderedAdded(current, node.key, html)));
      await spaced();
      const result = await send(asSender(sender), "comment", { mode: "create", parentAuthor: parent.author, parentPermlink: parent.permlink, permlink, body, root });
      if (result.ok) update((current) => confirmAdded(current, node.key));
      else {
        update((current) => rollBackAdded(current, node.key));
        showError(result.error, "comment");
      }
      return result;
    },
    async edit(sender, comment, body, original) {
      const before = latest.current;
      const parent = parseContentKey(comment.parentKey);
      update((current) => startEdit(current, comment.key, body));
      void render(body).then((html) => html !== null && update((current) => renderedEdit(current, comment.key, html)));
      await spaced();
      const result = await send(asSender(sender), "comment", { mode: "edit", parentAuthor: parent.author, parentPermlink: parent.permlink, permlink: comment.permlink, body, root, original });
      if (result.ok) update((current) => confirmEdit(current, comment.key));
      else {
        update((current) => rollBackEdit(current, comment.key, before));
        showError(result.error, "edit");
      }
      return result;
    },
    prune(loadedKeys) {
      const next = pruneAdded(latest.current, loadedKeys, now());
      if (next !== latest.current) update(() => next);
    },
    async remove(sender, comment) {
      update((current) => startDelete(current, comment.key));
      const result = await send(asSender(sender), "deleteComment", { permlink: comment.permlink, root });
      if (result.ok) update((current) => confirmDelete(current, comment.key));
      else {
        update((current) => rollBackDelete(current, comment.key));
        showError(result.error, "delete");
      }
      return result;
    },
  };
  return <ThreadWritingContext value={value}>{children}</ThreadWritingContext>;
}

export function useThreadWriting(): ThreadWriting | null {
  return useContext(ThreadWritingContext);
}

/** The heading's comment count with the viewer's unconfirmed additions and deletions. */
export function useCommentCount(total: number): number {
  const writing = useThreadWriting();
  return Math.max(0, total + (writing ? countChange(writing.changes) : 0));
}

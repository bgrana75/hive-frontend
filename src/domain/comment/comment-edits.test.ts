import { describe, expect, it } from "vitest";

import type { CommentNode } from "./comment";
import {
  addComment,
  changeOf,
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
  visibleChildren,
} from "./comment-edits";

const NOW = new Date("2026-12-22T12:00:00Z");
const post = { author: "bob", permlink: "post" };
const node = (permlink: string, parent = post) => pendingCommentNode({ author: "alice", permlink, parent, depth: 0, now: NOW });
const loaded: CommentNode[] = [{ ...node("existing"), bodyHtml: "<p>old</p>" }];

describe("the thread's optimistic changes", () => {
  it("builds a pending reply as a full CommentNode one level under its parent", () => {
    const reply = pendingCommentNode({ author: "alice", permlink: "re-x", parent: post, depth: 2, now: NOW });
    expect(reply).toMatchObject({ key: "alice/re-x", parentKey: "bob/post", url: "/@alice/re-x", depth: 2, canDelete: true, replyCount: 0 });
    expect(reply.payout).toEqual({ paidOut: false, milliHbd: 0 });
  });

  it("shows a new reply at once (plain text until rendered), then as sent", () => {
    let changes = addComment(NO_CHANGES, node("new"), "hello *there*", NOW.getTime());
    expect(visibleChildren(loaded, "bob/post", changes).map((c) => c.key)).toEqual(["alice/existing", "alice/new"]);
    expect(changeOf(changes, "alice/new")).toEqual({ kind: "added", status: "sending", body: "hello *there*" });
    changes = renderedAdded(changes, "alice/new", "<p>hello <em>there</em></p>");
    changes = confirmAdded(changes, "alice/new");
    expect(changeOf(changes, "alice/new")).toEqual({ kind: "added", status: "sent", body: undefined });
    expect(countChange(changes)).toBe(1);
    expect(visibleChildren(loaded, "bob/other", changes)).toHaveLength(1);
  });

  it("never shows a new reply among its own parent's siblings, even when a list claims its parent's key", () => {
    // A comment's own page lists that comment at the top; its new reply belongs only under it.
    const comment = { ...node("c1"), children: [] };
    const reply = pendingCommentNode({ author: "alice", permlink: "re-c1", parent: { author: "alice", permlink: "c1" }, depth: 2, now: NOW });
    const changes = addComment(NO_CHANGES, reply, "hi", 0);
    expect(visibleChildren([comment], "alice/c1", changes).map((c) => c.key)).toEqual(["alice/c1"]);
    expect(visibleChildren([], "alice/c1", changes).map((c) => c.key)).toEqual(["alice/re-c1"]);
  });

  it("removes a refused reply", () => {
    const changes = rollBackAdded(addComment(NO_CHANGES, node("new"), "x", 0), "alice/new");
    expect(changes.added).toEqual([]);
    expect(countChange(changes)).toBe(0);
  });

  it("drops replies the tree now contains, and sent ones after the TTL; never one still sending", () => {
    let changes = addComment(NO_CHANGES, node("a"), "a", 0);
    changes = confirmAdded(addComment(changes, node("b"), "b", 0), "alice/b");
    changes = confirmAdded(addComment(changes, node("c"), "c", 0), "alice/c");
    const pruned = pruneAdded(changes, new Set(["alice/b"]), PENDING_COMMENT_TTL_MS + 1);
    expect(pruned.added.map((entry) => entry.node.key)).toEqual(["alice/a"]);
    expect(pruneAdded(changes, new Set(), 1)).toBe(changes);
    // The tree containing it also means it is not shown twice before pruning.
    expect(visibleChildren([node("b")], "bob/post", changes).filter((c) => c.key === "alice/b")).toHaveLength(1);
  });

  it("edits: the new body shows once rendered; a failure restores the previous state", () => {
    const before = NO_CHANGES;
    let changes = startEdit(before, "alice/existing", "new text");
    expect(changeOf(changes, "alice/existing")).toEqual({ kind: "edited", status: "sending", body: "new text" });
    changes = renderedEdit(changes, "alice/existing", "<p>new text</p>");
    expect(visibleChildren(loaded, "bob/post", changes)[0]).toMatchObject({ bodyHtml: "<p>new text</p>", editedAt: NOW.toISOString() });
    expect(changeOf(confirmEdit(changes, "alice/existing"), "alice/existing")?.status).toBe("sent");
    expect(rollBackEdit(changes, "alice/existing", before).edited).toEqual({});
  });

  it("an edit of a reply still pending changes that reply", () => {
    let changes = confirmAdded(addComment(NO_CHANGES, node("new"), "first", 0), "alice/new");
    const before = changes;
    changes = startEdit(changes, "alice/new", "second");
    expect(changes.added[0].body).toBe("second");
    expect(rollBackEdit(changes, "alice/new", before).added[0].body).toBe("first");
  });

  it("deletes: hidden at once, back on failure, gone for good when confirmed", () => {
    const deleting = startDelete(NO_CHANGES, "alice/existing");
    expect(visibleChildren(loaded, "bob/post", deleting)).toEqual([]);
    expect(countChange(deleting)).toBe(-1);
    expect(visibleChildren(loaded, "bob/post", rollBackDelete(deleting, "alice/existing"))).toHaveLength(1);
    const pendingThenDeleted = confirmDelete(addComment(NO_CHANGES, node("new"), "x", 0), "alice/new");
    expect(pendingThenDeleted.added).toEqual([]);
  });
});

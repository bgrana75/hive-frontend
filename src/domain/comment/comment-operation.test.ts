import { describe, expect, it } from "vitest";

import {
  canDeleteComment,
  deletionBlockOf,
  commentInputSchema,
  commentMetadata,
  commentOperation,
  deleteCommentInputSchema,
  deleteCommentOperation,
  MAX_COMMENT_BODY_BYTES,
  MAX_JSON_METADATA_BYTES,
  replyOperation,
  utf8Length,
} from "./comment-operation";

const APP = "hivebr.app/0.1";
const root = { author: "bob", permlink: "the-post" };
const reply = { mode: "create" as const, parentAuthor: "bob", parentPermlink: "the-post", permlink: "re-bob-abc123", body: "Nice! @carol #photography", root };

describe("comment json_metadata", () => {
  it("writes app and format, then tags, users, links and images found in the body, in a fixed order", () => {
    const body = "Hi @carol and @dave.\n\n#Photography #hive\n\n![x](https://files.peakd.com/a.jpg)\n\nSee https://example.com/page";
    expect(commentMetadata(body, APP)).toBe(
      JSON.stringify({
        app: APP,
        format: "markdown",
        tags: ["photography", "hive"],
        users: ["carol", "dave"],
        links: ["https://example.com/page"],
        image: ["https://files.peakd.com/a.jpg"],
      }),
    );
  });

  it("leaves out empty lists", () => {
    expect(commentMetadata("plain words", APP)).toBe('{"app":"hivebr.app/0.1","format":"markdown"}');
  });

  it("stays within the size limit by cutting lists", () => {
    const body = Array.from({ length: 10 }, (_, i) => `https://example.com/${"x".repeat(900)}${i}`).join("\n");
    const json = commentMetadata(body, APP);
    expect(utf8Length(json)).toBeLessThanOrEqual(MAX_JSON_METADATA_BYTES);
    expect(JSON.parse(json).app).toBe(APP);
  });
});

describe("the comment operation", () => {
  it("a reply: parent fields from the input, the author from the session, no title", () => {
    expect(replyOperation("alice", reply, APP)).toEqual([
      "comment",
      {
        parent_author: "bob",
        parent_permlink: "the-post",
        author: "alice",
        permlink: "re-bob-abc123",
        title: "",
        body: "Nice! @carol #photography",
        json_metadata: '{"app":"hivebr.app/0.1","format":"markdown","tags":["photography"],"users":["carol"]}',
      },
    ]);
  });

  it("a root post is the same builder with an empty parent author and the category as parent permlink", () => {
    const [, op] = commentOperation("alice", { parentAuthor: "", parentPermlink: "hive-123", permlink: "my-post-x1", title: "My post", body: "text", tags: ["life", "travel"] }, APP);
    expect(op.parent_author).toBe("");
    expect(op.parent_permlink).toBe("hive-123");
    expect(op.title).toBe("My post");
    expect(JSON.parse(op.json_metadata).tags).toEqual(["life", "travel"]);
  });

  it("an edit is the same operation with the existing permlink and the full new body", () => {
    const edit = commentInputSchema.parse({ ...reply, mode: "edit", permlink: "old_style.permlink", body: "fixed" });
    expect(replyOperation("alice", edit, APP)[1]).toMatchObject({ permlink: "old_style.permlink", body: "fixed" });
  });

  it("validates input: new permlinks in our format, a non-empty body within the limit, valid names", () => {
    expect(commentInputSchema.safeParse(reply).success).toBe(true);
    for (const bad of [
      { permlink: "Has.Dots" },
      { body: "   " },
      { body: "x".repeat(MAX_COMMENT_BODY_BYTES + 1) },
      { body: "é".repeat(MAX_COMMENT_BODY_BYTES / 2 + 1) }, // bytes, not characters
      { parentAuthor: "Bad Name" },
      { mode: "replace" },
    ]) {
      expect(commentInputSchema.safeParse({ ...reply, ...bad }).success).toBe(false);
    }
  });

  it("delete_comment names only the session account's own comment", () => {
    const input = deleteCommentInputSchema.parse({ permlink: "re-bob-abc123", root });
    expect(JSON.stringify(deleteCommentOperation("alice", input))).toBe('["delete_comment",{"author":"alice","permlink":"re-bob-abc123"}]');
  });

  it("allows deletion only without replies, net positive votes or payout (the chain's rule)", () => {
    expect(canDeleteComment({ replyCount: 0, netRshares: 0, paidOut: false })).toBe(true);
    expect(canDeleteComment({ replyCount: 0, netRshares: -10, paidOut: false })).toBe(true);
    expect(canDeleteComment({ replyCount: 1, netRshares: 0, paidOut: false })).toBe(false);
    expect(canDeleteComment({ replyCount: 0, netRshares: 1, paidOut: false })).toBe(false);
    expect(canDeleteComment({ replyCount: 0, netRshares: 0, paidOut: true })).toBe(false);
  });

  it("deletionBlockOf says why the chain keeps it (payout first, then replies, then votes)", () => {
    expect(deletionBlockOf({ replyCount: 0, netRshares: -5, paidOut: false })).toBeNull();
    expect(deletionBlockOf({ replyCount: 2, netRshares: 9, paidOut: false })).toBe("replies");
    expect(deletionBlockOf({ replyCount: 0, netRshares: 9, paidOut: false })).toBe("votes");
    expect(deletionBlockOf({ replyCount: 2, netRshares: 9, paidOut: true })).toBe("paid-out");
  });
});

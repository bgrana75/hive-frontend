import { describe, expect, it } from "vitest";

import { threeSpeakVideoBlock } from "@/domain/media/video-upload";
import { SIGNING_BUILDERS } from "@/domain/signing/signing";

import {
  commentInputSchema,
  editableCommentText,
  editedCommentBody,
  editedCommentMetadata,
  MAX_JSON_METADATA_BYTES,
  replyOperation,
  utf8Length,
} from "./comment-operation";

const APP = "hivebr.app/0.1";
const PLAYER = "https://play.3speak.tv/embed?v=alice/abc123";
const PICTURE = "https://images.hive.blog/p/one.jpg";
const OTHER_PICTURE = "https://images.hive.blog/p/two.jpg";

/** A snap written on another front-end: its own app, the container's tag, a community, a custom key. */
const peakdSnap = {
  body: `First try #photo @carol ![](${PICTURE})`,
  metadata: JSON.stringify({
    app: "peakd/2026.12.1",
    format: "markdown",
    tags: ["hive-163772", "photo", "peak-snaps"],
    users: ["carol"],
    image: [PICTURE, "https://external.example/thumb.jpg"],
    dimensions: { [PICTURE]: { width: 800, height: 600 } },
  }),
};

const snapEdit = {
  mode: "edit" as const,
  parentAuthor: "peak.snaps",
  parentPermlink: "snaps-container-2026-12-31",
  permlink: "snap-abc123",
  body: "Second try #travel",
  root: { author: "alice", permlink: "snap-abc123" },
  original: peakdSnap,
};

describe("editing a reply or a snap", () => {
  it("never changes the parent, the permlink or the title, and sends no comment_options", () => {
    const input = commentInputSchema.parse(snapEdit);
    const operations = SIGNING_BUILDERS.comment.build("alice", input);
    expect(operations).toHaveLength(1);
    const [name, op] = operations[0];
    expect(name).toBe("comment");
    expect(op).toMatchObject({ parent_author: "peak.snaps", parent_permlink: "snaps-container-2026-12-31", author: "alice", permlink: "snap-abc123", title: "", body: "Second try #travel" });
  });

  it("keeps the metadata it does not manage, in its order, and brings the body's lists up to date", () => {
    const op = replyOperation("alice", commentInputSchema.parse(snapEdit), APP)[1];
    const metadata = JSON.parse(op.json_metadata);
    expect(Object.keys(metadata)).toEqual(["app", "format", "tags", "image", "dimensions"]);
    expect(metadata.app).toBe("peakd/2026.12.1");
    expect(metadata.dimensions).toEqual({ [PICTURE]: { width: 800, height: 600 } });
    // The old body's hashtag goes; the community and the container's tag stay first; the new hashtag follows.
    expect(metadata.tags).toEqual(["hive-163772", "peak-snaps", "travel"]);
    // The picture the old body held is gone with it; the thumbnail another app put there stays.
    expect(metadata.image).toEqual(["https://external.example/thumb.jpg"]);
    expect(metadata.users).toBeUndefined();
  });

  it("adds the new body's mentions, links and pictures", () => {
    const body = `Now with @dave ![](${OTHER_PICTURE}) and https://example.org/page`;
    const metadata = JSON.parse(editedCommentMetadata(peakdSnap, body, APP));
    expect(metadata.users).toEqual(["dave"]);
    expect(metadata.links).toContain("https://example.org/page");
    expect(metadata.image).toEqual([OTHER_PICTURE, "https://external.example/thumb.jpg"]);
  });

  it("writes metadata afresh when the original is not a JSON object", () => {
    for (const metadata of ["", "not json", "[1,2]", "null"]) {
      const result = JSON.parse(editedCommentMetadata({ body: "old", metadata }, "new #tag", APP));
      expect(result.app).toBe(APP);
      expect(result.tags).toContain("tag");
    }
  });

  it("stays within the metadata limit, cutting only what the edit adds", () => {
    const keep = "x".repeat(MAX_JSON_METADATA_BYTES - 600);
    const original = { body: "old", metadata: JSON.stringify({ app: "other/1", custom: keep, tags: ["hive-1"] }) };
    const links = Array.from({ length: 40 }, (_, index) => `https://example.org/a-rather-long-path-number-${index}`).join(" ");
    const json = editedCommentMetadata(original, links, APP);
    expect(utf8Length(json)).toBeLessThanOrEqual(MAX_JSON_METADATA_BYTES);
    const metadata = JSON.parse(json);
    expect(metadata.custom).toBe(keep);
    expect(metadata.tags).toEqual(["hive-1"]);
  });

  it("keeps a Short: the player line stays out of the text edited and comes back in the body sent", () => {
    const video = threeSpeakVideoBlock("alice", { asset: "abc123", thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 20 }, "");
    const original = { body: `${PLAYER}\n\nMy short`, metadata: JSON.stringify({ app: APP, tags: ["hive-1"], video, image: ["https://images.hive.blog/p/thumb.jpg"] }) };
    expect(editableCommentText(original, "alice")).toBe("My short");
    expect(editedCommentBody(original, "alice", "Better words")).toBe(`${PLAYER}\n\nBetter words`);
    const op = replyOperation("alice", commentInputSchema.parse({ ...snapEdit, body: "Better words", original }), APP)[1];
    expect(op.body).toBe(`${PLAYER}\n\nBetter words`);
    const metadata = JSON.parse(op.json_metadata);
    expect(metadata.video).toEqual(video);
    expect(metadata.image).toEqual(["https://images.hive.blog/p/thumb.jpg"]);
    // Someone else's video is not theirs to keep this way: the text is the body as it is.
    expect(editableCommentText(original, "bob")).toBe(original.body);
  });

  it("accepts the original only with an edit, within the chain's limits", () => {
    expect(commentInputSchema.safeParse(snapEdit).success).toBe(true);
    expect(commentInputSchema.safeParse({ ...snapEdit, mode: "create", permlink: "re-bob-abc123" }).success).toBe(false);
    expect(commentInputSchema.safeParse({ ...snapEdit, original: { body: "b", metadata: "x".repeat(MAX_JSON_METADATA_BYTES + 1) } }).success).toBe(false);
    // An edit without its original (an older client) still builds, with fresh metadata as before.
    const op = replyOperation("alice", commentInputSchema.parse({ ...snapEdit, original: undefined }), APP)[1];
    expect(JSON.parse(op.json_metadata).app).toBe(APP);
  });
});

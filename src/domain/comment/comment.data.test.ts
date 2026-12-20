import { describe, expect, it } from "vitest";

import { replyFingerprint } from "@/domain/content/content";

import { toReplyRecord } from "./comment.data";

type Row = Parameters<typeof toReplyRecord>[0];

/** A reply as hafsql.comments_table returns it (shape from a real row, 2026-12-20). */
const reply: Row = {
  id: 137990001,
  author: "actifit",
  permlink: "re-carrinm-20261220",
  parent_author: "carrinm",
  parent_permlink: "actifit-carrinm-20261220",
  root_author: "carrinm",
  root_permlink: "actifit-carrinm-20261220",
  body: "Congrats on providing **Proof of Activity** via your Actifit report! You have been rewarded 81.765 AFIT tokens.",
  created: new Date("2026-12-20T10:00:00Z"),
};

describe("toReplyRecord", () => {
  it("keeps the keys, a fingerprint of the opening and the word count, not the body", () => {
    const record = toReplyRecord(reply);
    expect(record).toEqual({
      sourceId: 137990001,
      author: "actifit",
      permlink: "re-carrinm-20261220",
      parentAuthor: "carrinm",
      parentPermlink: "actifit-carrinm-20261220",
      rootAuthor: "carrinm",
      rootPermlink: "actifit-carrinm-20261220",
      fingerprint: replyFingerprint(reply.body ?? ""),
      wordCount: 18,
      createdAt: reply.created,
    });
    expect(record).not.toHaveProperty("body");
  });

  it("is null for a post or a snap", () => {
    expect(toReplyRecord({ ...reply, parent_author: "" })).toBeNull();
    expect(toReplyRecord({ ...reply, parent_author: "peak.snaps" })).toBeNull();
  });

  it("tolerates a null body", () => {
    expect(toReplyRecord({ ...reply, body: null })).toMatchObject({ wordCount: 0 });
  });
});

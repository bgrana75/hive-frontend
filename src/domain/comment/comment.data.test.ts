import { describe, expect, it } from "vitest";

import { replyFingerprint } from "@/domain/content/content";

import { toComment, toReplyRecord } from "./comment.data";

type Row = Parameters<typeof toReplyRecord>[0];
type ThreadRow = Parameters<typeof toComment>[0];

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

const threadAsOf = new Date("2026-12-19T12:00:00Z");

/** A reply as the thread query returns it (shape from a real row, 2026-12-20). */
const threadRow: ThreadRow = {
  id: 1,
  author: "tegoshei",
  permlink: "hg-msg-mxmilxjj",
  parent_author: "hive-grove",
  parent_permlink: "hivegrove-campfire-2026-12-14",
  level: 1,
  body: "Good morning @shiftrox",
  created: new Date("2026-12-14T06:00:00Z"),
  last_edited: null,
  pending_payout_value: "0.012",
  payout: "0.000",
  depth: 1,
  children: 4,
  net_rshares: "0",
  is_muted: false,
  muted_reasons: 0,
  is_hidden: false,
  role_id: null,
  is_grayed: false,
  listed: false,
};

const context = {
  asOf: threadAsOf,
  render: (body: string) => `<p>${body}</p>`,
  automated: new Set(["curation-bot"]),
  likes: new Map([["tegoshei/hg-msg-mxmilxjj", 3]]),
};

describe("toComment", () => {
  it("maps a thread row to the Comment DTO", () => {
    expect(toComment(threadRow, context)).toEqual({
      key: "tegoshei/hg-msg-mxmilxjj",
      parentKey: "hive-grove/hivegrove-campfire-2026-12-14",
      author: {
        name: "tegoshei",
        avatarUrl: "https://images.hive.blog/u/tegoshei/avatar/small",
        profileUrl: "/@tegoshei",
      },
      permlink: "hg-msg-mxmilxjj",
      url: "/@tegoshei/hg-msg-mxmilxjj",
      bodyHtml: "<p>Good morning @shiftrox</p>",
      createdAt: "2026-12-14T06:00:00.000Z",
      editedAt: null,
      depth: 1,
      replyCount: 4,
      likeCount: 3,
      payout: { amount: "$0.01", paidOut: false, milliHbd: 12 },
      visibility: { hidden: false, reasons: [] },
      automated: false,
      canDelete: false,
    });
  });

  it("offers Delete only when the chain allows it: no replies, no net positive votes, not paid out", () => {
    expect(toComment({ ...threadRow, children: 0 }, context).canDelete).toBe(true);
    expect(toComment({ ...threadRow, children: 0, net_rshares: "-5000" }, context).canDelete).toBe(true);
    expect(toComment({ ...threadRow, children: 0, net_rshares: "1" }, context).canDelete).toBe(false);
    expect(toComment({ ...threadRow, children: 0 }, { ...context, asOf: new Date("2027-01-01T00:00:00Z") }).canDelete).toBe(false);
  });

  it("marks automated authors and moderated comments", () => {
    const bot = toComment({ ...threadRow, author: "curation-bot" }, context);
    expect(bot.automated).toBe(true);
    expect(bot.likeCount).toBe(0);
    const grey = toComment({ ...threadRow, is_grayed: true, muted_reasons: 4 }, context);
    expect(grey.visibility).toEqual({ hidden: true, reasons: ["mutedParent", "lowReputation"] });
  });

  it("falls back to the walk level when hivemind has not indexed the reply yet", () => {
    const fresh = toComment({ ...threadRow, depth: null, children: null, level: 2 }, context);
    expect(fresh.depth).toBe(2);
    expect(fresh.replyCount).toBe(0);
  });
});

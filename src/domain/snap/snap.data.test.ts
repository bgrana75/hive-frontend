import { describe, expect, it } from "vitest";

import { toSnapDetail, toSnapSummary } from "./snap.data";

type Row = Parameters<typeof toSnapDetail>[0];

const created = new Date("2026-12-23T03:52:37Z");
const asOf = new Date("2026-12-23T10:00:00Z");
const render = (body: string) => `<p>${body}</p>`;

const row: Row = {
  id: 7,
  author: "battleground4455",
  permlink: "wave-20261223t103438210z",
  parent_author: "ecency.waves",
  body: "Have a lovely Wednesday. Good morning. \n#ecency #waves",
  created_at: created,
  reply_count: 3,
  like_count: BigInt(12),
  pending_payout_hbd: BigInt(30),
  payout_hbd: BigInt(0),
  tags: ["ecency", "waves"],
  edited_at: null,
  moderation: 0,
  deleted: false,
};

describe("toSnapSummary", () => {
  it("maps a mirror row to the timeline DTO: source app, displayed body rendered, counts", () => {
    expect(toSnapSummary(row, asOf, render)).toEqual({
      id: 7,
      author: {
        name: "battleground4455",
        avatarUrl: "https://images.hive.blog/u/battleground4455/avatar/small",
        profileUrl: "/@battleground4455",
      },
      permlink: "wave-20261223t103438210z",
      url: "/@battleground4455/wave-20261223t103438210z",
      source: { container: "ecency.waves", app: "Waves" },
      createdAt: created.toISOString(),
      bodyHtml: "<p>Have a lovely Wednesday. Good morning.</p>",
      replyCount: 3,
      likeCount: 12,
      payout: { amount: "$0.03", paidOut: false, milliHbd: 30 },
    });
  });
});

describe("toSnapDetail", () => {
  it("adds visibility, the edit time and an excerpt for link previews", () => {
    const detail = toSnapDetail({ ...row, edited_at: new Date("2026-12-23T05:00:00Z") }, asOf, render);
    expect(detail.visibility).toEqual({ hidden: false, reasons: [] });
    expect(detail.editedAt).toBe("2026-12-23T05:00:00.000Z");
    expect(detail.excerpt).toBe("Have a lovely Wednesday. Good morning.");
    expect(detail.asOf).toBe(asOf.toISOString());
  });

  it("collapses a moderated or NSFW snap behind its notice", () => {
    expect(toSnapDetail({ ...row, moderation: 8 }, asOf, render).visibility).toEqual({ hidden: true, reasons: ["lowReputation"] });
    expect(toSnapDetail({ ...row, tags: ["nsfw"] }, asOf, render).visibility.reasons).toEqual(["nsfw"]);
  });
});

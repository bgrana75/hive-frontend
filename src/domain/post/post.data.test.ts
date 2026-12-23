import { describe, expect, it } from "vitest";

import { toPostDetail, toPostSummary } from "./post.data";

type Row = Parameters<typeof toPostSummary>[0];

const created = new Date("2026-12-18T12:00:00Z");
const asOf = new Date("2026-12-19T12:00:00Z");

const row: Row = {
  id: 42,
  author: "erikah",
  permlink: "almost-winter",
  title: " Almost Winter ",
  excerpt: "Oh, wait, I mean it's winter.",
  body: null,
  image: "https://i.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg",
  community: "hive-194913",
  community_title: "Photography Lovers",
  topic: "photography",
  created_at: created,
  reply_count: 22,
  like_count: 86,
  pending_payout_hbd: BigInt(14990),
  payout_hbd: BigInt(0),
};

describe("toPostSummary", () => {
  it("maps a feed row to the card DTO", () => {
    const post = toPostSummary(row, asOf);
    expect(post).toEqual({
      id: 42,
      author: {
        name: "erikah",
        avatarUrl: "https://images.hive.blog/u/erikah/avatar/small",
        profileUrl: "/@erikah",
      },
      permlink: "almost-winter",
      url: "/@erikah/almost-winter",
      title: "Almost Winter",
      excerpt: "Oh, wait, I mean it's winter.",
      thumbnailUrl: expect.stringMatching(/^https:\/\/images\.hive\.blog\/p\/\w+\?format=match&mode=fit$/),
      community: {
        name: "hive-194913",
        title: "Photography Lovers",
        url: "/c/hive-194913",
        avatarUrl: "https://images.hive.blog/u/hive-194913/avatar/small",
      },
      topic: null,
      createdAt: "2026-12-18T12:00:00.000Z",
      replyCount: 22,
      likeCount: 86,
      payout: { amount: "$14.99", paidOut: false, milliHbd: 14990 },
      mobileMedia: "image",
    });
  });

  it("links the topic when the post is in no community", () => {
    const post = toPostSummary({ ...row, community: null, community_title: null }, asOf);
    expect(post.community).toBeNull();
    expect(post.topic).toEqual({ tag: "photography", url: "/t/photography" });
  });

  it("derives the excerpt from the body until the stored one exists", () => {
    const post = toPostSummary({ ...row, excerpt: null, body: "## Hello **world** ![](https://x.example/a.jpg)" }, asOf);
    expect(post.excerpt).toBe("Hello world");
  });

  it("drops an image that is not an http(s) URL and falls back to the excerpt on phones", () => {
    const post = toPostSummary({ ...row, image: "javascript:alert(1)" }, asOf);
    expect(post.thumbnailUrl).toBeNull();
    expect(post.mobileMedia).toBe("excerpt");
  });

  it("shows the final payout after seven days", () => {
    const post = toPostSummary({ ...row, payout_hbd: BigInt(13240) }, new Date("2026-12-26T12:00:00Z"));
    expect(post.payout).toEqual({ amount: "$13.24", paidOut: true, milliHbd: 13240 });
  });

  it("accepts a bigint like count from the database", () => {
    expect(toPostSummary({ ...row, like_count: BigInt(5) }, asOf).likeCount).toBe(5);
  });
});

describe("toPostDetail", () => {
  const detailRow = {
    ...row,
    source_body: "Hello @alice",
    tags: ["photography", "winter"],
    edited_at: new Date("2026-12-18T15:00:00Z"),
    moderation: 0,
    community_nsfw: false,
    deleted: false,
  };
  const render = (body: string) => `<p>${body}</p>`;

  it("extends the card DTO through toPostSummary, adding the page fields", () => {
    const post = toPostDetail(detailRow, asOf, render);
    expect(post).toEqual({
      ...toPostSummary(row, asOf),
      bodyHtml: "<p>Hello @alice</p>",
      tags: [
        { tag: "photography", url: "/t/photography" },
        { tag: "winter", url: "/t/winter" },
      ],
      editedAt: "2026-12-18T15:00:00.000Z",
      visibility: { hidden: false, reasons: [] },
      payoutDaysLeft: 6,
      asOf: asOf.toISOString(),
    });
  });

  it("hides a moderated post, and an NSFW one by tag or by its community", () => {
    expect(toPostDetail({ ...detailRow, moderation: 8 }, asOf, render).visibility).toEqual({
      hidden: true,
      reasons: ["lowReputation"],
    });
    expect(toPostDetail({ ...detailRow, tags: ["nsfw"] }, asOf, render).visibility.reasons).toEqual(["nsfw"]);
    expect(toPostDetail({ ...detailRow, community_nsfw: true }, asOf, render).visibility.reasons).toEqual(["nsfw"]);
  });

  it("has no payout countdown once paid out", () => {
    expect(toPostDetail(detailRow, new Date("2026-12-26T12:00:00Z"), render).payoutDaysLeft).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { scopeFilter, toPostDetail, toPostSummary } from "./post.data";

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
  video_embed: "",
  community: "hive-194913",
  community_title: "Photography Lovers",
  topic: "photography",
  created_at: created,
  reply_count: 22,
  like_count: 86,
  pending_payout_hbd: BigInt(14990),
  payout_hbd: BigInt(0),
  cross_post_author: null,
  cross_post_permlink: null,
  author_reputation: null,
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
      payout: { paidOut: false, milliHbd: 14990 },
      mobileMedia: "image",
      video: null,
    });
  });

  describe("the author's reputation", () => {
    it("is the usual score of the stored raw value", () => {
      expect(toPostSummary({ ...row, author_reputation: BigInt("372116842935476") }, asOf).authorReputation).toBe(75);
      expect(toPostSummary({ ...row, author_reputation: BigInt(0) }, asOf).authorReputation).toBe(25);
      expect(toPostSummary({ ...row, author_reputation: BigInt("-12000000000") }, asOf).authorReputation).toBe(15);
    });

    it("is absent when we hold none, never a placeholder", () => {
      expect(toPostSummary(row, asOf)).not.toHaveProperty("authorReputation");
    });
  });

  describe("a post that leads with a video", () => {
    it("carries the video, with the post's image as its still", () => {
      const post = toPostSummary({ ...row, video_embed: "https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef" }, asOf);
      expect(post.video).toEqual({
        provider: "3speak",
        id: "vitorinov1deos/oinu4gef",
        url: "https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef",
        name: "3Speak",
      });
      expect(post.thumbnailUrl).toMatch(/^https:\/\/images\.hive\.blog\/p\//);
    });

    it("uses YouTube's own still, proxied, when the post has no image, and shows the video on phones", () => {
      const post = toPostSummary({ ...row, image: null, excerpt: "Some words", video_embed: "https://youtu.be/dQw4w9WgXcQ" }, asOf);
      expect(post.video?.provider).toBe("youtube");
      expect(post.thumbnailUrl).toMatch(/^https:\/\/images\.hive\.blog\/p\//);
      expect(post.mobileMedia).toBe("image");
    });

    it("plays a video file with no still at all", () => {
      const post = toPostSummary({ ...row, image: null, video_embed: "https://ipfs.skatehive.app/ipfs/bafybeiabc" }, asOf);
      expect(post.video).toMatchObject({ provider: "video", name: "Skatehive" });
      expect(post.thumbnailUrl).toBeNull();
      expect(post.mobileMedia).toBe("image");
    });

    it("ignores a stored URL that is not one we play, and rows not derived yet", () => {
      expect(toPostSummary({ ...row, video_embed: "https://vimeo.com/1" }, asOf).video).toBeNull();
      expect(toPostSummary({ ...row, video_embed: null }, asOf).video).toBeNull();
    });
  });

  it("gives a post with several pictures its gallery, proxied and cover first; none for one picture or a video", () => {
    const images = [row.image ?? "", "https://files.example/two.jpg", "https://files.example/three.jpg"];
    const post = toPostSummary({ ...row, images }, asOf);
    expect(post.images).toHaveLength(3);
    expect(post.images?.[0]).toBe(post.thumbnailUrl);
    expect(post.images?.every((url) => url.startsWith("https://images.hive.blog/"))).toBe(true);
    expect(toPostSummary({ ...row, images: images.slice(0, 1) }, asOf).images).toBeUndefined();
    expect(toPostSummary({ ...row, images, video_embed: "https://youtu.be/dQw4w9WgXcQ" }, asOf)).not.toHaveProperty("images");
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
    expect(post.payout).toEqual({ paidOut: true, milliHbd: 13240 });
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

  it("renders a video post's body without its lead player (watch page) and any other body whole", () => {
    const seen: unknown[] = [];
    const spy = (body: string, extras?: unknown) => {
      seen.push(extras);
      return body;
    };
    toPostDetail(detailRow, asOf, spy);
    const video = { ...detailRow, video_embed: "https://play.3speak.tv/embed?v=alice/abcd1234", source_body: "https://play.3speak.tv/embed?v=alice/abcd1234\n\nHi" };
    toPostDetail(video, asOf, spy);
    toPostDetail({ ...video, moderation: 8 }, asOf, spy);
    expect(seen.map((extras) => (extras as { withoutLeadVideo: boolean }).withoutLeadVideo)).toEqual([false, true, false]);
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

describe("scopeFilter", () => {
  it("keeps the posts that lead with a video we play, or only 3Speak's", () => {
    const all = scopeFilter({ kind: "videos", source: "all" });
    expect(all.sql).toBe("AND c.cross_post_author IS NULL AND c.video_embed <> ''");
    const threeSpeak = scopeFilter({ kind: "videos", source: "3speak" });
    expect(threeSpeak.text).toBe("AND c.cross_post_author IS NULL AND c.video_embed <> '' AND c.video_embed ~ $1");
    expect(threeSpeak.values).toEqual([expect.stringContaining("3speak")]);
  });

  it("narrows the other scopes as before", () => {
    expect(scopeFilter({ kind: "community", name: "hive-1" }).values).toEqual(["hive-1"]);
  });

  it("keeps cross-posts out of every scope but a community's and an author's (docs/RECOMMENDER.md)", () => {
    expect(scopeFilter({ kind: "all" }).sql).toBe("AND c.cross_post_author IS NULL");
    expect(scopeFilter({ kind: "topic", tag: "travel" }).sql).toContain("c.cross_post_author IS NULL");
    expect(scopeFilter({ kind: "community", name: "hive-1" }).sql).not.toContain("cross_post");
    expect(scopeFilter({ kind: "author", name: "alice" }).sql).not.toContain("cross_post");
  });
});

describe("toPostSummary on a cross-post row (its original's content)", () => {
  it("keeps the original's address and adds the Cross-posted by line", () => {
    const post = toPostSummary(
      { ...row, cross_post: { author: "alice", permlink: "almost-winter-hive-222", community: "hive-222", community_title: " Winter ", created_at: asOf } },
      asOf,
    );
    expect(post.url).toBe("/@erikah/almost-winter");
    expect(post.crossPost).toEqual({
      by: { name: "alice", avatarUrl: "https://images.hive.blog/u/alice/avatar/small", profileUrl: "/@alice" },
      community: expect.objectContaining({ name: "hive-222", title: "Winter" }),
      createdAt: asOf.toISOString(),
      url: "/@alice/almost-winter-hive-222",
    });
    expect(toPostSummary(row, asOf).crossPost).toBeUndefined();
  });
});

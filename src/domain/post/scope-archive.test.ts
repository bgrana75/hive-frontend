import { describe, expect, it } from "vitest";

import { toContentRecord, type ChainContent } from "@/domain/content/content.data";

import { scopeChainRows, toChainPostRow, toPostSummary, type PostDetailRow, type PostRow } from "./post.data";

/**
 * A community's or topic's New past the mirror: chain rows become the same rows (and cards) as
 * mirror rows, and keep to the same public rules and scope.
 */

const asOf = new Date("2026-12-27T12:00:00Z");

/** The fixture post as HafSQL's lookup gives it (comments_table columns). */
const hafsqlPost = {
  id: 137985005,
  author: "aafeng",
  permlink: "macbook",
  parent_author: "",
  parent_permlink: "hive-105017",
  title: "Finally a MacBook",
  body: "Some words here about the new machine and why it was worth the wait.",
  category: "hive-105017",
  tags: ["cn", "work"],
  metadata: { app: "hiveblog/0.1", tags: ["cn", "work"], image: ["https://images.hive.blog/a.png"], format: "markdown" },
  created: new Date("2026-11-20T09:09:00Z"),
  last_edited: null,
  deleted: false,
  pending_payout_value: "0.000",
  payout: "7.896",
};

function chainRow(overrides: Partial<typeof hafsqlPost> = {}, moderation = 0, reblogs: ReadonlyMap<string, number> = new Map([["aafeng/macbook", 2]])): PostDetailRow {
  const record = toContentRecord({ ...hafsqlPost, ...overrides });
  if (!record) throw new Error("not a post");
  const chain = { record, moderation, replyCount: 4, source: "primary" } as unknown as ChainContent;
  return toChainPostRow(chain, record, { title: "HIVE CN", isNsfw: false }, new Map([["aafeng/macbook", 9]]), new Map([["aafeng", BigInt("372116842935476")]]), reblogs);
}

describe("a post read from the chain and the same post in the mirror", () => {
  it("make the same card (only the list key differs; likes and reblogs both from our indexes)", () => {
    const record = toContentRecord(hafsqlPost);
    if (!record) throw new Error("not a post");
    const mirrored: PostRow = {
      id: 42,
      author: record.author,
      permlink: record.permlink,
      title: record.title,
      excerpt: record.excerpt,
      body: null,
      image: record.images[0] ?? null,
      video_embed: record.videoEmbed,
      community: record.community,
      community_title: "HIVE CN",
      topic: record.tags[0] ?? null,
      created_at: record.createdAt,
      reply_count: 4,
      like_count: 9,
      pending_payout_hbd: record.pendingPayoutHbd,
      payout_hbd: record.payoutHbd,
      reblog_count: 2,
      cross_post_author: null,
      cross_post_permlink: null,
      author_reputation: BigInt("372116842935476"),
    };
    const fromMirror = toPostSummary(mirrored, asOf);
    const fromChain = toPostSummary(chainRow(), asOf);
    const { id: mirrorId, ...mirrorCard } = fromMirror;
    const { id: chainId, ...chainCard } = fromChain;
    expect(mirrorId).toBe(42);
    expect(chainId).toBe(137985005);
    expect(chainCard).toEqual(mirrorCard);
    expect(fromChain.reblogCount).toBe(2);
    // Old rows: likes from our index when it has them, the final payout.
    expect(fromChain.likeCount).toBe(9);
    expect(fromChain.payout).toEqual({ paidOut: true, milliHbd: 7896 });
  });
});

describe("a chain post nobody reblogged (in our index)", () => {
  it("shows 0 reblogs, as a mirrored one does, never a blank count", () => {
    expect(toPostSummary(chainRow({}, 0, new Map()), asOf).reblogCount).toBe(0);
  });
});

describe("scopeChainRows", () => {
  const community = { kind: "community", name: "hive-105017" } as const;
  const topic = { kind: "topic", tag: "work" } as const;

  it("applies the public rule: deleted, NSFW and moderated posts are left out", () => {
    const rows = [
      chainRow(),
      chainRow({ permlink: "gone", deleted: true }),
      chainRow({ permlink: "nsfw", tags: ["nsfw"], metadata: { ...hafsqlPost.metadata, tags: ["nsfw"] } }),
      chainRow({ permlink: "muted" }, 1),
    ];
    expect(scopeChainRows(community, rows).map(({ permlink }) => permlink)).toEqual(["macbook"]);
  });

  it("keeps a community's own posts only, and a topic's tagged posts only", () => {
    const elsewhere = chainRow({ permlink: "other", category: "hive-1", parent_permlink: "hive-1" });
    expect(scopeChainRows(community, [chainRow(), elsewhere]).map(({ permlink }) => permlink)).toEqual(["macbook"]);
    const untagged = chainRow({ permlink: "untagged", tags: ["cn"], metadata: { ...hafsqlPost.metadata, tags: ["cn"] } });
    expect(scopeChainRows(topic, [chainRow(), untagged]).map(({ permlink }) => permlink)).toEqual(["macbook"]);
  });

  it("leaves cross-posts out of a topic and keeps them in a community (shown as their originals)", () => {
    const crossPost = { ...chainRow({ permlink: "xpost" }), cross_post_author: "bob", cross_post_permlink: "original" };
    expect(scopeChainRows(topic, [crossPost])).toEqual([]);
    expect(scopeChainRows(community, [crossPost])).toHaveLength(1);
  });
});

import { describe, expect, it } from "vitest";

import { MORE_VIDEOS, moreVideosOf } from "./more-videos";
import type { PostSummary } from "./post";

const video = { provider: "3speak" as const, id: "x/y", url: "https://3speak.tv/watch?v=x/y", name: "3Speak" };

function post(author: string, permlink: string, withVideo = true): PostSummary {
  return {
    id: author.length * 1000 + permlink.length,
    author: { name: author, avatarUrl: "", profileUrl: `/@${author}` },
    permlink,
    url: `/@${author}/${permlink}`,
    title: permlink,
    excerpt: "",
    thumbnailUrl: null,
    video: withVideo ? video : null,
    community: null,
    topic: null,
    createdAt: "2026-12-25T00:00:00.000Z",
    replyCount: 0,
    likeCount: 0,
    payout: { paidOut: false, milliHbd: 0 },
    mobileMedia: "image",
  };
}

const keys = (posts: PostSummary[]) => posts.map((p) => `${p.author.name}/${p.permlink}`);

describe("moreVideosOf", () => {
  const current = { author: "alice", permlink: "now" };

  it("lists the author's videos first, then the community's, then Hot, each once and never the page's own", () => {
    const out = moreVideosOf(current, {
      author: [post("alice", "now"), post("alice", "a1"), post("alice", "a2")],
      community: [post("bob", "c1"), post("alice", "a1")],
      hot: [post("carol", "h1"), post("bob", "c1"), post("dave", "h2")],
    });
    expect(keys(out)).toEqual(["alice/a1", "alice/a2", "bob/c1", "carol/h1", "dave/h2"]);
  });

  it("caps each nearer source and the whole list, and skips posts without a video", () => {
    const many = (author: string, n: number) => Array.from({ length: n }, (_, i) => post(author, `p${i}`));
    const out = moreVideosOf(current, { author: many("alice", 9), community: many("bob", 9), hot: [post("eve", "plain", false), ...many("carol", 20)] });
    expect(out).toHaveLength(MORE_VIDEOS.total);
    expect(out.filter((p) => p.author.name === "alice")).toHaveLength(MORE_VIDEOS.perAuthor);
    expect(out.filter((p) => p.author.name === "bob")).toHaveLength(MORE_VIDEOS.perCommunity);
    expect(out.some((p) => p.author.name === "eve")).toBe(false);
  });
});

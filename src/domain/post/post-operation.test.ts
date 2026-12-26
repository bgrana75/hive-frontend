import { describe, expect, it } from "vitest";

import { MAX_JSON_METADATA_BYTES, utf8Length } from "@/domain/comment/comment-operation";

import { withCoverFirst } from "@/domain/content/content";

import {
  coverToSend,
  currentCover,
  editableTags,
  parsePostTag,
  postCategory,
  postFormProblems,
  postInputSchema,
  postOperation,
  postOperations,
  addsToOwnBlog,
  postTagLimit,
  type PostInput,
} from "./post-operation";

const APP = "hivebr.app/0.1";
const blogPost: PostInput = {
  mode: "create",
  permlink: "my-trip-mjq3k2x1b4zq",
  title: "  My trip  ",
  body: "Day one ![beach](https://i.example/beach.jpg) and https://i.example/sunset.png #sunsets",
  tags: ["travel", "photo"],
  community: null,
  category: "travel",
};
const communityPost: PostInput = { ...blogPost, community: "hive-193552", category: "hive-193552" };

describe("the root post operation", () => {
  it("is a comment with an empty parent author; a blog post's category is its first tag", () => {
    const [name, op] = postOperation("alice", postInputSchema.parse(blogPost), APP);
    expect(name).toBe("comment");
    expect(op).toMatchObject({ parent_author: "", parent_permlink: "travel", author: "alice", permlink: "my-trip-mjq3k2x1b4zq", title: "My trip" });
    expect(Object.keys(op)).toEqual(["parent_author", "parent_permlink", "author", "permlink", "title", "body", "json_metadata"]);
    expect(JSON.parse(op.json_metadata)).toEqual({
      app: APP,
      format: "markdown",
      tags: ["travel", "photo", "sunsets"],
      image: ["https://i.example/beach.jpg", "https://i.example/sunset.png"],
    });
  });

  it("a community post is filed under its community (category) and carries it as the first tag", () => {
    const [, op] = postOperation("alice", postInputSchema.parse(communityPost), APP);
    expect(op.parent_permlink).toBe("hive-193552");
    expect(JSON.parse(op.json_metadata).tags).toEqual(["hive-193552", "travel", "photo", "sunsets"]);
  });

  it("keeps the community when the metadata must be cut to fit", () => {
    const longBody = Array.from({ length: 10 }, (_, i) => `![x](https://i.example/${"p".repeat(900)}${i}.jpg) https://l.example/${"q".repeat(900)}${i}`).join(" ");
    const [, op] = postOperation("alice", postInputSchema.parse({ ...communityPost, body: longBody }), APP);
    expect(utf8Length(op.json_metadata)).toBeLessThanOrEqual(MAX_JSON_METADATA_BYTES);
    expect(JSON.parse(op.json_metadata).tags[0]).toBe("hive-193552");
  });

  it("never more than 10 tags in all, the community counting as one", () => {
    const tags = Array.from({ length: 9 }, (_, i) => `t${i}`);
    const [, op] = postOperation("alice", postInputSchema.parse({ ...communityPost, tags, body: "#extra words" }), APP);
    expect(JSON.parse(op.json_metadata).tags).toHaveLength(10);
    expect(JSON.parse(op.json_metadata).tags[0]).toBe("hive-193552");
  });

  it("an edit sends the post's existing category and permlink, even an old-style one", () => {
    const edit = postInputSchema.parse({ ...blogPost, mode: "edit", permlink: "old_style.permlink", category: "life", tags: ["travel"] });
    expect(postOperation("alice", edit, APP)[1]).toMatchObject({ permlink: "old_style.permlink", parent_permlink: "life" });
  });
});

describe("postInputSchema", () => {
  it("accepts a blog post and a community post", () => {
    expect(postInputSchema.safeParse(blogPost).success).toBe(true);
    expect(postInputSchema.safeParse(communityPost).success).toBe(true);
    expect(postInputSchema.safeParse({ ...communityPost, tags: [] }).success).toBe(true);
  });

  it("refuses what the chain or the allow-list would refuse, or what would misfile the post", () => {
    for (const bad of [
      { title: "   " },
      { title: "t".repeat(256) },
      { title: "é".repeat(128) }, // 256 bytes
      { body: "  " },
      { body: "x".repeat(50_001) },
      { tags: [] }, // a blog post needs its category tag
      { category: "photo" }, // not the first tag
      { tags: ["Travel"] },
      { tags: ["travel", "travel"] },
      { tags: ["hive-193552"] },
      { tags: ["café"] },
      { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      { permlink: "Has.Dots" }, // new posts use our permlink format
      { permlink: "" },
      { community: "photography" },
    ]) {
      expect(postInputSchema.safeParse({ ...blogPost, ...bad }).success).toBe(false);
    }
    expect(postInputSchema.safeParse({ ...communityPost, category: "travel" }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...communityPost, tags: Array.from({ length: 10 }, (_, i) => `t${i}`) }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...blogPost, mode: "publish" }).success).toBe(false);
  });
});

describe("post tags", () => {
  it("normalises typed text through the one tag normaliser", () => {
    expect(parsePostTag("  #Travel ")).toEqual({ ok: true, tag: "travel" });
    expect(parsePostTag("Street Photography")).toEqual({ ok: true, tag: "street-photography" });
    expect(parsePostTag("   ")).toBeNull();
  });

  it("says why text is not a post tag", () => {
    expect(parsePostTag("hive-193552")).toEqual({ ok: false, problem: "community" });
    expect(parsePostTag("x".repeat(25))).toEqual({ ok: false, problem: "too-long" });
    expect(parsePostTag("café")).toEqual({ ok: false, problem: "format" });
    expect(parsePostTag("!!!")).toEqual({ ok: false, problem: "format" });
  });

  it("limits and the category", () => {
    expect(postTagLimit(null)).toBe(10);
    expect(postTagLimit("hive-1")).toBe(9);
    expect(postCategory("hive-1", ["travel"])).toBe("hive-1");
    expect(postCategory(null, ["travel", "food"])).toBe("travel");
    expect(postCategory(null, [])).toBeNull();
  });

  it("an existing post's tags become editable tags without the community or unwritable ones", () => {
    expect(editableTags(["hive-193552", "travel", "Food", "português"], "hive-193552")).toEqual(["travel", "food"]);
    expect(editableTags("nonsense", null)).toEqual([]);
  });
});

describe("postFormProblems", () => {
  it("names each field's problem", () => {
    expect(postFormProblems({ mode: "create", title: "Hi", tags: ["a"], community: null })).toEqual({});
    expect(postFormProblems({ mode: "create", title: " ", tags: [], community: null })).toEqual({ title: "empty", tags: "required" });
    expect(postFormProblems({ mode: "create", title: "t".repeat(256), tags: [], community: "hive-1" })).toEqual({ title: "too-long" });
    expect(postFormProblems({ mode: "edit", title: "Hi", tags: [], community: null })).toEqual({});
    expect(postFormProblems({ mode: "create", title: "Hi", tags: Array.from({ length: 10 }, (_, i) => `t${i}`), community: "hive-1" })).toEqual({ tags: "too-many" });
  });
});

describe("a post's cover", () => {
  const one = "https://images.hive.blog/one.jpg";
  const two = "https://images.hive.blog/two.jpg";
  const body = `![](${one}) text ![](${two})`;

  it("withCoverFirst puts a listed cover first and ignores anything else", () => {
    expect(withCoverFirst([one, two], two)).toEqual([two, one]);
    expect(withCoverFirst([one, two], "https://other.example/x.jpg")).toEqual([one, two]);
    expect(withCoverFirst([one, two], null)).toEqual([one, two]);
  });

  it("coverToSend sends only a body picture other than the first", () => {
    expect(coverToSend(body, two)).toBe(two);
    expect(coverToSend(body, one)).toBeNull();
    expect(coverToSend(body, "https://other.example/x.jpg")).toBeNull();
    expect(coverToSend(body, null)).toBeNull();
  });

  it("currentCover reads the post's first metadata image back when it is a later body picture", () => {
    expect(currentCover({ image: [two, one] }, body)).toBe(two);
    expect(currentCover({ image: [one, two] }, body)).toBeNull();
    expect(currentCover({ image: ["https://other.example/x.jpg"] }, body)).toBeNull();
    expect(currentCover({}, body)).toBeNull();
  });

  it("the input schema refuses a cover that is not in the body", () => {
    const input = { mode: "create", permlink: "my-trip-mjq3k2x1b4zq", title: "Trip", body, tags: ["travel"], community: null, category: "travel" };
    expect(postInputSchema.safeParse({ ...input, cover: two }).success).toBe(true);
    expect(postInputSchema.safeParse({ ...input, cover: "https://other.example/x.jpg" }).success).toBe(false);
    expect(postInputSchema.safeParse(input).success).toBe(true);
  });
});

describe("a post's operations and the author's blog", () => {
  const video = { asset: "abc123xyz", thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 42 };
  const names = (input: PostInput) => postOperations("alice", postInputSchema.parse(input), APP).map(([name]) => name);
  const ownReblog = ["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "follow", json: JSON.stringify(["reblog", { account: "alice", author: "alice", permlink: blogPost.permlink }]) }];

  it.each([
    ["no community (always on the blog)", blogPost, ["comment"]],
    ["no community, with a video", { ...blogPost, video }, ["comment", "comment_options"]],
    ["a community, shown on the blog", { ...communityPost, showOnBlog: true }, ["comment", "custom_json"]],
    ["a community, shown on the blog, with a video", { ...communityPost, showOnBlog: true, video }, ["comment", "comment_options", "custom_json"]],
    ["a community only", { ...communityPost, showOnBlog: false }, ["comment"]],
    ["a community only (no choice sent)", communityPost, ["comment"]],
    ["a community only, with a video", { ...communityPost, showOnBlog: false, video }, ["comment", "comment_options"]],
  ] as const)("%s", (_, input, expected) => {
    expect(names(input as PostInput)).toEqual(expected);
  });

  it("the blog's operation is the author's own reblog of the new post, last, built by the one reblog builder", () => {
    const operations = postOperations("alice", postInputSchema.parse({ ...communityPost, showOnBlog: true, video }), APP);
    expect(operations.at(-1)).toEqual(ownReblog);
    expect(addsToOwnBlog({ mode: "create", community: "hive-193552", showOnBlog: true })).toBe(true);
    expect(addsToOwnBlog({ mode: "create", community: null, showOnBlog: true })).toBe(false);
    expect(addsToOwnBlog({ mode: "edit", community: "hive-193552", showOnBlog: true })).toBe(false);
  });

  it("refuses the choice where it means nothing: a blog post, or an edit", () => {
    expect(postInputSchema.safeParse({ ...blogPost, showOnBlog: true }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...communityPost, mode: "edit", showOnBlog: true }).success).toBe(false);
    expect(postInputSchema.safeParse({ ...blogPost, showOnBlog: false }).success).toBe(true);
    expect(postInputSchema.safeParse({ ...communityPost, mode: "edit", showOnBlog: false }).success).toBe(true);
  });
});

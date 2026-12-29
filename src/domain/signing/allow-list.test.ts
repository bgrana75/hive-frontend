import { describe, expect, it } from "vitest";

import { isSignableBatch } from "@/server/signer/signer";

import { contentImages } from "@/domain/content/content";

import { EMPTY_PROFILE_FIELDS } from "@/domain/user/profile-edit";

import { buildPostingOperations, SIGNING_BUILDERS } from "./signing";

/**
 * The two allow-lists agree: what each registry builder makes from a valid input passes the signer
 * gateway's own shape check (src/server/signer/signer.ts). A builder change that the gateway would
 * refuse fails here, not in production.
 */
const post = {
  mode: "create",
  permlink: "my-trip-mjq3k2x1b4zq",
  title: "My trip",
  body: "Day one ![beach](https://i.example/beach.jpg) with @bob #sunsets https://example.com/page",
  tags: ["travel", "photo"],
  community: null,
  category: "travel",
} as const;

describe("registry builders against the gateway allow-list", () => {
  it.each([
    ["post", post],
    ["post", { ...post, community: "hive-193552", category: "hive-193552", tags: Array.from({ length: 9 }, (_, i) => `t${i}`) }],
    ["post", { ...post, body: `${post.body} ![two](https://i.example/two.jpg)`, cover: "https://i.example/two.jpg" }],
    ["editPost", { ...post, mode: "edit", permlink: "old_style.permlink", category: "life" }],
    ["editPost", { ...post, mode: "edit", permlink: "old_style.permlink", category: "life", body: `${post.body} ![two](https://i.example/two.jpg)`, cover: "https://i.example/two.jpg" }],
    ["editPost", { ...post, mode: "edit", tags: [], community: "hive-193552", category: "hive-193552" }],
    ["comment", { mode: "create", parentAuthor: "bob", parentPermlink: "post", permlink: "re-bob-abc123", body: "Hi #x @y", root: { author: "bob", permlink: "post" } }],
    ["snap", { container: "peak.snaps", containerPermlink: "snap-container-1797900480", permlink: "re-peak-snaps-abc123", body: "Hi #x" }],
    // A snap naming a community: the hive-NNN tag first in its metadata, no signer change.
    ["snap", { container: "peak.snaps", containerPermlink: "snap-container-1797900480", permlink: "re-peak-snaps-abc123", body: "Hi #x", community: "hive-193552" }],
    ["deleteComment", { permlink: "re-bob-abc123", root: { author: "bob", permlink: "post" } }],
    ["reblog", { author: "bob", permlink: "post", reblog: true }],
    ["reblog", { author: "bob.dotted", permlink: "old_style.permlink", reblog: false }],
    ["claimRewards", { rewardHive: "0.000 HIVE", rewardHbd: "1.204 HBD", rewardVests: "5811.402215 VESTS" }],
    ["updateProfile", { fields: { ...EMPTY_PROFILE_FIELDS, name: "Alice" }, base: "", reset: false }],
    ["updateProfile", { fields: { ...EMPTY_PROFILE_FIELDS, about: "x" }, base: '{"profile":{"about":"old"},"app":{"k":[1,2]}}', reset: false }],
    ["updateProfile", { fields: EMPTY_PROFILE_FIELDS, base: "{not json", reset: true }],
  ] as const)("%s builds an operation the signer accepts", (action, input) => {
    const operations = buildPostingOperations("alice", action, input);
    expect(operations).not.toBeNull();
    expect(isSignableBatch(operations ?? [])).toBe(true);
  });
});

describe("a community post shown on the author's blog", () => {
  const input = { ...post, community: "hive-193552", category: "hive-193552", showOnBlog: true };

  it("builds the post and its author's own reblog, which the signer accepts only with the post action's new-post context", () => {
    const operations = buildPostingOperations("alice", "post", input) ?? [];
    expect(operations.map(([name]) => name)).toEqual(["comment", "custom_json"]);
    expect(isSignableBatch(operations, { newRootPost: SIGNING_BUILDERS.post.newRootPost })).toBe(true);
    expect(isSignableBatch(operations)).toBe(false);
  });

  it("no other action carries that context; an edit or a blog post cannot ask for it", () => {
    expect(Object.entries(SIGNING_BUILDERS).filter(([, builder]) => "newRootPost" in builder).map(([action]) => action)).toEqual(["post"]);
    expect(buildPostingOperations("alice", "editPost", { ...input, mode: "edit" })).toBeNull();
    expect(buildPostingOperations("alice", "post", { ...post, showOnBlog: true })).toBeNull();
    expect(buildPostingOperations("alice", "post", { ...input, showOnBlog: false })?.map(([name]) => name)).toEqual(["comment"]);
  });
});

describe("a post's cover", () => {
  const body = `${post.body} ![two](https://i.example/two.jpg)`;
  const metadataOf = (input: object) => {
    const [operation] = buildPostingOperations("alice", "post", input) ?? [];
    return operation && operation[0] === "comment" ? (JSON.parse(operation[1].json_metadata) as { image?: string[] }) : null;
  };

  it("puts the chosen picture first in metadata image, the rest in body order", () => {
    expect(metadataOf({ ...post, body })?.image).toEqual(["https://i.example/beach.jpg", "https://i.example/two.jpg"]);
    expect(metadataOf({ ...post, body, cover: "https://i.example/two.jpg" })?.image).toEqual(["https://i.example/two.jpg", "https://i.example/beach.jpg"]);
  });

  it("the card shows what the author chose: our mapper reads the written metadata back with the cover first, on a new post and on an edit", () => {
    const three = `${body} ![three](https://i.example/three.jpg)`;
    for (const mode of ["create", "edit"] as const) {
      const input = { ...post, mode, body: three, cover: "https://i.example/three.jpg", ...(mode === "edit" ? { permlink: "old_style.permlink" } : {}) };
      const operations = buildPostingOperations("alice", mode === "edit" ? "editPost" : "post", input);
      // The cover changes only metadata: the signer's shape check still passes.
      expect(isSignableBatch(operations ?? [])).toBe(true);
      const [operation] = operations ?? [];
      const metadata: unknown = operation && operation[0] === "comment" ? JSON.parse(operation[1].json_metadata) : null;
      expect(contentImages(metadata, three)).toEqual(["https://i.example/three.jpg", "https://i.example/beach.jpg", "https://i.example/two.jpg"]);
    }
  });

  it("refuses a cover that is not one of the body's pictures", () => {
    expect(buildPostingOperations("alice", "post", { ...post, body, cover: "https://evil.example/x.jpg" })).toBeNull();
    expect(buildPostingOperations("alice", "editPost", { ...post, mode: "edit", body, cover: "https://evil.example/x.jpg" })).toBeNull();
  });
});

describe("reblog", () => {
  it("builds the session account's reblog and undo under the follow id", () => {
    const [reblog] = buildPostingOperations("alice", "reblog", { author: "bob", permlink: "post", reblog: true }) ?? [];
    expect(reblog).toEqual(["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "follow", json: '["reblog",{"account":"alice","author":"bob","permlink":"post"}]' }]);
  });

  it("a reblog of one's own post is built (the wallet may send it) but the signer refuses it", () => {
    const operations = buildPostingOperations("alice", "reblog", { author: "alice", permlink: "post", reblog: true });
    expect(isSignableBatch(operations ?? [])).toBe(false);
  });

  it("refuses an input with another account or a bad key", () => {
    expect(buildPostingOperations("alice", "reblog", { author: "bob", permlink: "post" })).toBeNull();
    expect(buildPostingOperations("alice", "reblog", { author: "Bob", permlink: "post", reblog: true })).toBeNull();
    const [operation] = buildPostingOperations("alice", "reblog", { author: "bob", permlink: "post", reblog: true, account: "carol" }) ?? [];
    expect(JSON.stringify(operation)).not.toContain("carol");
  });
});

describe("claimRewards", () => {
  it("builds exactly the account's own claim", () => {
    expect(buildPostingOperations("alice", "claimRewards", { rewardHive: "1.000 HIVE", rewardHbd: "0.000 HBD", rewardVests: "0.000000 VESTS" })).toEqual([
      ["claim_reward_balance", { account: "alice", reward_hive: "1.000 HIVE", reward_hbd: "0.000 HBD", reward_vests: "0.000000 VESTS" }],
    ]);
  });

  it.each([
    { rewardHive: "0.000 HIVE", rewardHbd: "0.000 HBD", rewardVests: "0.000000 VESTS" },
    { rewardHive: "1 HIVE", rewardHbd: "0.000 HBD", rewardVests: "0.000000 VESTS" },
    { rewardHive: "1.000 HBD", rewardHbd: "0.000 HBD", rewardVests: "0.000000 VESTS" },
    { rewardHive: "1.000 HIVE", rewardHbd: "0.000 HBD", rewardVests: "0.000000 VESTS", account: "bob" },
  ])("refuses a malformed or empty input %#", (input) => {
    expect(buildPostingOperations("alice", "claimRewards", input)).toBeNull();
  });
});

describe("updateProfile", () => {
  it("builds only the account's own posting metadata, keeping every other key", () => {
    const operations = buildPostingOperations("alice", "updateProfile", {
      fields: { ...EMPTY_PROFILE_FIELDS, name: "Alice" },
      base: '{"profile":{"name":"Old","about":"gone"},"tokens":[1]}',
      reset: false,
    });
    expect(operations).toEqual([
      ["account_update2", { account: "alice", json_metadata: "", posting_json_metadata: '{"profile":{"name":"Alice","version":2},"tokens":[1]}', extensions: [] }],
    ]);
  });

  it("refuses metadata that is not JSON without a confirmed reset, and fields that fail their checks", () => {
    for (const input of [
      { fields: EMPTY_PROFILE_FIELDS, base: "{not json", reset: false },
      { fields: { ...EMPTY_PROFILE_FIELDS, website: "javascript:alert(1)" }, base: "", reset: false },
      { fields: { ...EMPTY_PROFILE_FIELDS, profileImage: "ftp://files.example/a.jpg" }, base: "", reset: false },
      { fields: { ...EMPTY_PROFILE_FIELDS, name: "x".repeat(41) }, base: "", reset: false },
      { fields: EMPTY_PROFILE_FIELDS, base: JSON.stringify({ blob: "x".repeat(16_384) }), reset: false },
      { fields: EMPTY_PROFILE_FIELDS, base: "" },
    ]) {
      expect(buildPostingOperations("alice", "updateProfile", input)).toBeNull();
    }
  });
});

describe("3Speak uploads: the builders and the signer's rule agree", () => {
  const asset = "abc123xyz";
  const video = { asset, thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 42 };
  const snap = { container: "peak.snaps", containerPermlink: "snap-container-1797900480", permlink: "re-peak-snaps-abc123", body: "Look", video };
  const context = { issuedVideoAssets: [asset] };

  it.each([
    ["snap", snap],
    ["snap", { ...snap, body: "", community: "hive-193552" }], // a Short without a caption
    ["post", { ...post, video }],
    ["post", { ...post, body: "", video: { asset, thumbnail: null, duration: null } }],
    ["post", { ...post, video, cover: video.thumbnail }],
  ] as const)("a new %s with a video is the comment and its reward split, accepted with the issued asset only", (action, input) => {
    const operations = buildPostingOperations("alice", action, input) ?? [];
    expect(operations.map(([name]) => name)).toEqual(["comment", "comment_options"]);
    expect(isSignableBatch(operations, context)).toBe(true);
    expect(isSignableBatch(operations)).toBe(false);
    expect(isSignableBatch(operations, { issuedVideoAssets: ["other-asset"] })).toBe(false);
    expect(isSignableBatch(operations.slice(0, 1))).toBe(true); // the comment alone stays an ordinary post
  });

  it("an edit of a video post keeps the block and never sends the reward split again", () => {
    const operations = buildPostingOperations("alice", "editPost", { ...post, mode: "edit", video }) ?? [];
    expect(operations.map(([name]) => name)).toEqual(["comment"]);
    expect(isSignableBatch(operations)).toBe(true);
  });

  it("leads the body with the player line and writes the block for the author's own asset", () => {
    const [[, comment], [, options]] = buildPostingOperations("alice", "post", { ...post, video }) as [[string, Record<string, string>], [string, unknown]];
    expect(comment.body.startsWith(`https://play.3speak.tv/embed?v=alice/${asset}\n\n`)).toBe(true);
    const metadata = JSON.parse(comment.json_metadata) as { image: string[]; video: { info: { author: string; permlink: string } } };
    expect(metadata.image[0]).toBe(video.thumbnail);
    expect(metadata.video.info).toMatchObject({ author: "alice", permlink: asset });
    expect(options).toMatchObject({
      author: "alice",
      permlink: post.permlink,
      extensions: [[0, { beneficiaries: [{ account: "encoder.pay", weight: 100 }, { account: "threespeakfund", weight: 1000 }] }]],
    });
  });

  it("refuses an empty body without a video, and a malformed video input", () => {
    expect(buildPostingOperations("alice", "snap", { ...snap, body: "", video: undefined })).toBeNull();
    expect(buildPostingOperations("alice", "post", { ...post, body: "" })).toBeNull();
    for (const bad of [{ asset: "Bad Asset", thumbnail: null, duration: null }, { asset, thumbnail: "http://x.example/a.jpg", duration: null }, { asset, thumbnail: null, duration: -1 }]) {
      expect(buildPostingOperations("alice", "post", { ...post, video: bad })).toBeNull();
    }
  });
});

import { describe, expect, it } from "vitest";

import { isSignableBatch } from "@/server/signer/signer";

import { EMPTY_PROFILE_FIELDS } from "@/domain/user/profile-edit";

import { buildPostingOperations } from "./signing";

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

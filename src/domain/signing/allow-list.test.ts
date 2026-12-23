import { describe, expect, it } from "vitest";

import { isSignableBatch } from "@/server/signer/signer";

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
    ["editPost", { ...post, mode: "edit", permlink: "old_style.permlink", category: "life" }],
    ["editPost", { ...post, mode: "edit", tags: [], community: "hive-193552", category: "hive-193552" }],
    ["comment", { mode: "create", parentAuthor: "bob", parentPermlink: "post", permlink: "re-bob-abc123", body: "Hi #x @y", root: { author: "bob", permlink: "post" } }],
    ["deleteComment", { permlink: "re-bob-abc123", root: { author: "bob", permlink: "post" } }],
  ] as const)("%s builds an operation the signer accepts", (action, input) => {
    const operations = buildPostingOperations("alice", action, input);
    expect(operations).not.toBeNull();
    expect(isSignableBatch(operations ?? [])).toBe(true);
  });
});

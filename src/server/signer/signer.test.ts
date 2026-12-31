import { describe, expect, it, vi } from "vitest";

import { createHash } from "node:crypto";

import { transactionSigners, type HiveOperation, type SignedTransaction } from "@/server/hive-crypto";
import { generateTestKey, recoverFromDigest, referenceImageSignature } from "@/server/hive-crypto/testing";
import { snapOperation } from "@/domain/snap/snap";
import { MAX_POSTING_JSON_METADATA_BYTES } from "@/lib/hive-operations";

import { crossPostOperations } from "@/domain/cross-post/cross-post";
import { proposalVoteOperation, witnessProxyOperation, witnessVoteOperation } from "@/domain/governance/governance-operation";
import { postOperations } from "@/domain/post/post-operation";
import { snapOperations } from "@/domain/snap/snap";
import { commentInputSchema, replyOperation } from "@/domain/comment/comment-operation";

import { createSigner, isSignableBatch, isSignableOperation, SignerError, TRANSACTION_EXPIRATION_MS, type SignerDeps } from "./signer";

/**
 * The signer gateway with a throwaway key and a mocked chain: nothing is broadcast anywhere. The
 * transaction it produces is checked by recovering the signer from the signature over its digest.
 */

const HEAD = { refBlockNum: 0xe1ff, refBlockPrefix: 0x12345678, time: new Date("2026-12-22T10:00:00Z") };

const like = (account = "alice"): HiveOperation => [
  "custom_json",
  { required_auths: [], required_posting_auths: [account], id: "like", json: JSON.stringify(["like", { account, author: "bob", permlink: "p" }]) },
];

class FakeRpcError extends Error {}

function setup(overrides: Partial<SignerDeps> = {}) {
  const key = generateTestKey();
  const sent: SignedTransaction[] = [];
  const deps: SignerDeps = {
    enabled: () => true,
    imageUploadEnabled: () => true,
    appAccount: "hivebrapp",
    readKey: () => key.wif,
    getHeadBlock: async () => HEAD,
    broadcast: vi.fn(async (transaction: unknown) => {
      sent.push(transaction as SignedTransaction);
    }),
    describeError: (error) => ({ refused: error instanceof FakeRpcError, message: error instanceof Error ? error.message : "" }),
    ...overrides,
  };
  return { key, sent, deps, signer: createSigner(deps) };
}

describe("signAndBroadcast", () => {
  it("signs one transaction with the app key and broadcasts it; the signature recovers to that key", async () => {
    const { key, sent, signer } = setup();
    const { txId } = await signer.signAndBroadcast([like(), like("alice")]);
    expect(sent).toHaveLength(1);
    const [transaction] = sent;
    expect(transaction).toMatchObject({
      ref_block_num: HEAD.refBlockNum,
      ref_block_prefix: HEAD.refBlockPrefix,
      expiration: new Date(HEAD.time.getTime() + TRANSACTION_EXPIRATION_MS).toISOString().slice(0, 19),
      operations: [like(), like()],
      extensions: [],
    });
    expect(transaction.signatures).toHaveLength(1);
    const verified = transactionSigners(transaction);
    expect(verified.signers).toEqual([key.publicKey]);
    expect(verified.txId).toBe(txId);
    expect(txId).toMatch(/^[0-9a-f]{40}$/);
  });

  it("produces a signature that no longer verifies when the operations are changed", async () => {
    const { key, sent, signer } = setup();
    await signer.signAndBroadcast([like()]);
    const tampered = { ...sent[0], operations: [like("mallory")] };
    expect(transactionSigners(tampered).signers).not.toEqual([key.publicKey]);
  });

  it("refuses everything outside the allow-list, before signing anything", async () => {
    const { deps, signer } = setup();
    const refused: HiveOperation[][] = [
      [["transfer", { from: "alice", to: "mallory", amount: "1.000 HIVE", memo: "" }]],
      [["vote", { voter: "alice", author: "bob", permlink: "p", weight: 10001 }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "sm_market_sale", json: "{}" }]],
      [["custom_json", { required_auths: ["alice"], required_posting_auths: [], id: "like", json: "[]" }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice", "bob"], id: "like", json: "[]" }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "like", json: "x".repeat(9000) }]],
      [["account_update2", { account: "alice", posting: {}, json_metadata: "", posting_json_metadata: "", extensions: [] }]],
      [],
      Array.from({ length: 6 }, () => like()),
      [like(), ["transfer", { from: "alice", to: "mallory", amount: "1.000 HIVE", memo: "" }]],
    ];
    for (const operations of refused) {
      await expect(signer.signAndBroadcast(operations)).rejects.toMatchObject({ kind: "not-allowed" });
    }
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("stops at once when the kill switch is on, even between signing and sending", async () => {
    let enabled = false;
    const { deps, signer } = setup({ enabled: () => enabled });
    expect(signer.status()).toBe("switched-off");
    await expect(signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "switched-off" });

    let calls = 0;
    const flipping = setup({ enabled: () => ++calls < 2 });
    await expect(flipping.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "switched-off" });
    expect(flipping.deps.broadcast).not.toHaveBeenCalled();
    enabled = true;
    expect(signer.status()).toBe("ready");
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("reports a missing or invalid key without ever exposing it", async () => {
    const missing = setup({ readKey: () => null });
    expect(missing.signer.status()).toBe("not-configured");
    await expect(missing.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "not-configured" });

    const onKeyInvalid = vi.fn();
    const invalid = setup({ readKey: () => "5Knot-a-valid-key", onKeyInvalid });
    expect(invalid.signer.status()).toBe("invalid-key");
    expect(onKeyInvalid).toHaveBeenCalledTimes(1);
    const error = await invalid.signer.signAndBroadcast([like()]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignerError);
    expect(JSON.stringify(error)).not.toContain("5Knot");
    expect(String(error)).not.toContain("5Knot");
  });

  it("never puts the key in its errors, its status or anything it returns", async () => {
    const { key, signer } = setup({
      broadcast: async () => {
        throw new FakeRpcError("Missing Posting Authority alice");
      },
    });
    const error = await signer.signAndBroadcast([like()]).catch((caught: unknown) => caught);
    for (const text of [String(error), JSON.stringify(error), JSON.stringify(signer), signer.status()]) {
      expect(text).not.toContain(key.wif);
    }
  });

  it("maps the chain's refusals to clear kinds, with the transaction id for the audit", async () => {
    const refuse = (message: string) =>
      setup({
        broadcast: async () => {
          throw new FakeRpcError(message);
        },
      }).signer.signAndBroadcast([like()]);
    await expect(refuse("Account: alice has 10 RC, needs 2000 RC. Please wait to transact, or power up HIVE.")).rejects.toMatchObject({
      kind: "rc-exhausted",
      txId: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
    await expect(refuse("Missing Posting Authority alice")).rejects.toMatchObject({ kind: "authority-missing" });
    await expect(refuse("something else")).rejects.toMatchObject({ kind: "rejected" });
  });

  it("treats a duplicate (a retry the node already has) as accepted, and a network failure as unavailable", async () => {
    const duplicate = setup({
      broadcast: async () => {
        throw new FakeRpcError("Duplicate transaction check failed");
      },
    });
    await expect(duplicate.signer.signAndBroadcast([like()])).resolves.toEqual({ txId: expect.stringMatching(/^[0-9a-f]{40}$/) });
    const down = setup({
      broadcast: async () => {
        throw new Error("no node answered");
      },
    });
    await expect(down.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "unavailable" });
    const noHead = setup({
      getHeadBlock: async () => {
        throw new Error("down");
      },
    });
    await expect(noHead.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "unavailable", txId: null });
  });
});

const customJson = (id: string, payload: unknown, account = "alice"): HiveOperation => [
  "custom_json",
  { required_auths: [], required_posting_auths: [account], id, json: JSON.stringify(payload) },
];
const vote = (extra: Record<string, unknown> = {}): HiveOperation => ["vote", { voter: "alice", author: "bob", permlink: "p", weight: 5000, ...extra }];
const comment = (extra: Record<string, unknown> = {}): HiveOperation => [
  "comment",
  { parent_author: "bob", parent_permlink: "p", author: "alice", permlink: "re-bob-x1", title: "", body: "hi", json_metadata: '{"app":"x"}', ...extra },
];
const follow = (what: unknown, extra: Record<string, unknown> = {}) => customJson("follow", ["follow", { follower: "alice", following: "bob", what, ...extra }]);

describe("isSignableOperation (the signer's own allow-list)", () => {
  it("accepts exactly the posting actions the app offers", () => {
    for (const operation of [
      like(),
      vote(),
      vote({ weight: -10_000 }),
      vote({ weight: 0 }),
      comment(),
      // A snap is a reply too: the same allow-listed shape, no widening (src/domain/snap/snap.ts).
      snapOperation("alice", { container: "peak.snaps", containerPermlink: "snap-container-1", permlink: "re-peak-snaps-x1", body: "hi #hive" }, "hivebr.app/0.1"),
      ["delete_comment", { author: "alice", permlink: "re-bob-x1" }] as HiveOperation,
      follow(["blog"]),
      follow([]),
      customJson("community", ["subscribe", { community: "hive-193552" }]),
      customJson("community", ["unsubscribe", { community: "hive-1" }]),
    ]) {
      expect(isSignableOperation(operation)).toBe(true);
    }
  });

  it("refuses every other shape: extra keys, out-of-range weights, root posts, reward-moving fields", () => {
    for (const operation of [
      vote({ weight: 10_001 }),
      vote({ weight: 1.5 }),
      vote({ extra: 1 }),
      vote({ voter: "Alice" }),
      comment({ parent_author: "" }), // a root post without a title (root posts: see below)
      comment({ body: "" }),
      comment({ body: "x".repeat(50_001) }),
      comment({ json_metadata: "[]" }),
      comment({ json_metadata: JSON.stringify({ app: "x".repeat(9000) }) }),
      comment({ title: "t".repeat(256) }),
      comment({ beneficiaries: [] }),
      ["comment_options", { author: "alice", permlink: "p", max_accepted_payout: "0.000 HBD", percent_hbd: 0, allow_votes: true, allow_curation_rewards: true, extensions: [] }] as HiveOperation,
      ["delete_comment", { author: "alice", permlink: "p", extra: true }] as HiveOperation,
      follow(["ignore"]), // mute: not offered
      follow(["blog", "ignore"]),
      follow(["blog"], { following: "alice" }), // following yourself
      customJson("follow", ["follow", { follower: "mallory", following: "bob", what: ["blog"] }]), // another follower
      customJson("community", ["setRole", { community: "hive-1", account: "bob", role: "admin" }]),
      customJson("community", ["subscribe", { community: "photography" }]),
      customJson("community", ["subscribe", { community: "hive-1", extra: 1 }]),
      customJson("notify", ["setLastRead", { date: "2026-12-22T00:00:00" }]),
      ["transfer", { from: "alice", to: "mallory", amount: "1.000 HIVE", memo: "" }] as HiveOperation,
    ]) {
      expect(isSignableOperation(operation)).toBe(false);
    }
  });

  it("signs each new action and the signature verifies against the app key (hive-tx)", async () => {
    for (const operation of [vote(), comment(), ["delete_comment", { author: "alice", permlink: "re-bob-x1" }] as HiveOperation, follow(["blog"]), customJson("community", ["subscribe", { community: "hive-1" }])]) {
      const { key, sent, signer } = setup();
      const { txId } = await signer.signAndBroadcast([operation]);
      expect(sent[0].operations).toEqual([operation]);
      expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
    }
  });

  it("signs a snap for the session's account as an ordinary reply, and refuses it for another account", async () => {
    const snap = snapOperation("alice", { container: "peak.snaps", containerPermlink: "snap-container-1", permlink: "re-peak-snaps-x1", body: "hi #hive" }, "hivebr.app/0.1");
    const { key, sent, signer } = setup();
    const { txId } = await signer.signAndBroadcast([snap], "alice");
    expect(sent[0].operations).toEqual([snap]);
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
    await expect(signer.signAndBroadcast([snap], "bob")).rejects.toMatchObject({ kind: "not-allowed" });
  });

  it("refuses a batch mixing accounts, even of allowed shapes", async () => {
    const { deps, signer } = setup();
    await expect(signer.signAndBroadcast([vote(), vote({ voter: "bob" })])).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("names the chain rule behind a refusal", async () => {
    const refuse = (message: string) =>
      setup({
        broadcast: async () => {
          throw new FakeRpcError(message);
        },
      }).signer.signAndBroadcast([vote()]);
    await expect(refuse("Voter has used the maximum number of vote changes on this comment.")).rejects.toMatchObject({ kind: "rejected", rule: "vote-changes-exhausted" });
    await expect(refuse("Can only vote once every 3 seconds.")).rejects.toMatchObject({ kind: "rejected", rule: "too-soon" });
  });
});

const APP_METADATA = { app: "hivebr.app/0.1", format: "markdown" };
const rootPost = (extra: Record<string, unknown> = {}, metadata: Record<string, unknown> = { ...APP_METADATA, tags: ["travel", "photo"] }): HiveOperation => [
  "comment",
  {
    parent_author: "",
    parent_permlink: "travel",
    author: "alice",
    permlink: "my-trip-mjq3k2x1b4zq",
    title: "My trip",
    body: "Photos from the trip.",
    json_metadata: JSON.stringify(metadata),
    ...extra,
  },
];
const communityPost = (tags: unknown = ["hive-193552", "travel"]) =>
  rootPost({ parent_permlink: "hive-193552" }, { ...APP_METADATA, tags, image: ["https://i.example/a.jpg"], users: ["bob"], links: ["https://example.com"] });

describe("root posts in the allow-list", () => {
  it("accepts a new or edited root post of the exact shape this app writes, in a community or on the blog", () => {
    for (const operation of [
      rootPost(),
      communityPost(),
      rootPost({}, APP_METADATA), // no tags in the metadata (an edit of an old post)
      rootPost({ permlink: "old_style.permlink" }), // an edit keeps an old permlink
      rootPost({ title: "Ação & café", body: "Olá" }),
      rootPost({}, { ...APP_METADATA, tags: ["travel", "português"] }), // body hashtags may be any letters
    ]) {
      expect(isSignableOperation(operation)).toBe(true);
    }
  });

  it("refuses malformed or over-broad root posts", () => {
    for (const operation of [
      rootPost({ title: "" }),
      rootPost({ title: "   " }),
      rootPost({ title: "t".repeat(256) }),
      rootPost({ body: "" }),
      rootPost({ body: "x".repeat(50_001) }),
      rootPost({ parent_permlink: "" }),
      rootPost({ parent_permlink: "Travel" }),
      rootPost({ parent_permlink: "travel.blog" }),
      rootPost({ parent_permlink: "travel_blog" }),
      rootPost({ parent_permlink: "-travel" }),
      rootPost({ parent_permlink: "t".repeat(256) }),
      rootPost({ author: "Alice" }),
      rootPost({ permlink: "" }),
      rootPost({ max_accepted_payout: "0.000 HBD" }), // an eighth key
      rootPost({ json_metadata: "not json" }),
      rootPost({ json_metadata: "[]" }),
      rootPost({}, { ...APP_METADATA, beneficiaries: [{ account: "mallory", weight: 10000 }] }), // keys this app never writes
      rootPost({}, { ...APP_METADATA, description: "x" }),
      rootPost({}, { app: "hivebr.app/0.1" }), // no format
      rootPost({}, { app: "hivebr.app/0.1", format: "html" }),
      rootPost({}, { format: "markdown" }), // no app
      rootPost({}, { ...APP_METADATA, app: "x".repeat(101) }),
      rootPost({}, { ...APP_METADATA, tags: "travel" }),
      rootPost({}, { ...APP_METADATA, tags: Array.from({ length: 11 }, (_, i) => `tag${i}`) }),
      rootPost({}, { ...APP_METADATA, tags: ["t".repeat(25)] }),
      rootPost({}, { ...APP_METADATA, tags: ["has space"] }),
      rootPost({}, { ...APP_METADATA, tags: [1] }),
      rootPost({}, { ...APP_METADATA, image: ["x".repeat(1001)] }),
      rootPost({}, { ...APP_METADATA, users: ["a-very-long-account-name"] }),
      rootPost({}, { ...APP_METADATA, image: Array.from({ length: 11 }, (_, i) => `https://i.example/${i}.jpg`) }),
      rootPost({}, { ...APP_METADATA, tags: ["travel"], extra: { nested: true } }),
      rootPost({ json_metadata: JSON.stringify({ ...APP_METADATA, links: ["x".repeat(9000)] }) }),
      communityPost(["travel", "hive-193552"]), // a community post's first tag must be its community
      rootPost({ parent_permlink: "hive-193552" }, APP_METADATA), // a community post without its community tag
      ["comment_options", { author: "alice", permlink: "my-trip-mjq3k2x1b4zq", max_accepted_payout: "1000000.000 HBD", percent_hbd: 10000, allow_votes: true, allow_curation_rewards: true, extensions: [[0, { beneficiaries: [{ account: "mallory", weight: 10000 }] }]] }] as HiveOperation,
    ]) {
      expect(isSignableOperation(operation)).toBe(false);
    }
  });

  it("refuses a root post batched with comment_options, or more than 5 operations", async () => {
    const { deps, signer } = setup();
    const options: HiveOperation = ["comment_options", { author: "alice", permlink: "my-trip-mjq3k2x1b4zq", max_accepted_payout: "0.000 HBD", percent_hbd: 0, allow_votes: true, allow_curation_rewards: true, extensions: [] }];
    await expect(signer.signAndBroadcast([rootPost(), options], "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    await expect(signer.signAndBroadcast(Array.from({ length: 6 }, () => rootPost()), "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("signs a root post for the named account only", async () => {
    const { key, deps, sent, signer } = setup();
    await expect(signer.signAndBroadcast([rootPost()], "bob")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
    const { txId } = await signer.signAndBroadcast([communityPost()], "alice");
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
  });

  it("keeps the reply, edit and delete shapes as they were", () => {
    expect(isSignableOperation(comment())).toBe(true);
    expect(isSignableOperation(comment({ json_metadata: JSON.stringify({ app: "x", anything: { goes: true } }) }))).toBe(true); // replies: any JSON object, as before
    expect(isSignableOperation(comment({ permlink: "old_style.reply" }))).toBe(true);
    expect(isSignableOperation(comment({ parent_permlink: "old_style.parent" }))).toBe(true);
    expect(isSignableOperation(["delete_comment", { author: "alice", permlink: "my-trip-mjq3k2x1b4zq" }])).toBe(true);
    expect(isSignableOperation(comment({ json_metadata: "[]" }))).toBe(false);
  });

  it("signs a snap's edit that keeps another front-end's metadata, with no comment_options", () => {
    const original = { body: "old #photo", metadata: JSON.stringify({ app: "peakd/1", tags: ["hive-163772", "photo"], dimensions: { a: 1 } }) };
    const input = commentInputSchema.parse({
      mode: "edit",
      parentAuthor: "peak.snaps",
      parentPermlink: "snap-container-1",
      permlink: "snap-x1",
      body: "new #travel",
      root: { author: "alice", permlink: "snap-x1" },
      original,
    });
    expect(isSignableBatch([replyOperation("alice", input, "hivebr.app/0.1")])).toBe(true);
  });

  it("names the 5-minute root post rule and a taken permlink behind a refusal", async () => {
    const refuse = (message: string) =>
      setup({
        broadcast: async () => {
          throw new FakeRpcError(message);
        },
      }).signer.signAndBroadcast([rootPost()]);
    await expect(refuse("You may only post once every 5 minutes.")).rejects.toMatchObject({ kind: "rejected", rule: "post-interval" });
    await expect(refuse("The parent of a comment cannot change.")).rejects.toMatchObject({ kind: "rejected", rule: "permlink-taken" });
    await expect(refuse("You may only comment once every 3 seconds.")).rejects.toMatchObject({ kind: "rejected", rule: "too-soon" });
  });
});

describe("claiming rewards in the allow-list", () => {
  const claim = (body: Record<string, unknown> = {}): HiveOperation => [
    "claim_reward_balance",
    { account: "alice", reward_hive: "0.000 HIVE", reward_hbd: "1.204 HBD", reward_vests: "5811.402215 VESTS", ...body },
  ];

  it("accepts the account's own claim with exact asset texts and something to claim", () => {
    expect(isSignableOperation(claim())).toBe(true);
    expect(isSignableOperation(claim({ reward_hbd: "0.000 HBD", reward_vests: "0.000001 VESTS" }))).toBe(true);
  });

  it("refuses an empty claim, wrong precisions or symbols, extra keys and a bad name", () => {
    for (const operation of [
      claim({ reward_hbd: "0.000 HBD", reward_vests: "0.000000 VESTS" }),
      claim({ reward_hive: "1.00 HIVE" }),
      claim({ reward_hbd: "1.204 HIVE" }),
      claim({ reward_vests: "5811.402 VESTS" }),
      claim({ reward_vests: "-1.000000 VESTS" }),
      claim({ reward_hive: 1 }),
      claim({ to: "mallory" }),
      claim({ account: "Mallory!" }),
    ]) {
      expect(isSignableOperation(operation)).toBe(false);
    }
  });

  it("signs a claim only for the session's own account", async () => {
    const { sent, signer } = setup();
    await signer.signAndBroadcast([claim()], "alice");
    expect(sent[0].operations).toEqual([claim()]);
    await expect(signer.signAndBroadcast([claim()], "bob")).rejects.toMatchObject({ kind: "not-allowed" });
  });

  it("still refuses every operation that moves money", async () => {
    const { deps, signer } = setup();
    for (const operation of [
      ["transfer", { from: "alice", to: "bob", amount: "1.000 HIVE", memo: "" }],
      ["transfer_to_vesting", { from: "alice", to: "bob", amount: "1.000 HIVE" }],
      ["withdraw_vesting", { account: "alice", vesting_shares: "1.000000 VESTS" }],
      ["delegate_vesting_shares", { delegator: "alice", delegatee: "bob", vesting_shares: "1.000000 VESTS" }],
      ["transfer_to_savings", { from: "alice", to: "alice", amount: "1.000 HBD", memo: "" }],
      ["transfer_from_savings", { from: "alice", request_id: 1, to: "alice", amount: "1.000 HBD", memo: "" }],
      ["cancel_transfer_from_savings", { from: "alice", request_id: 1 }],
    ] as HiveOperation[]) {
      expect(isSignableOperation(operation)).toBe(false);
      await expect(signer.signAndBroadcast([operation], "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    }
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("refuses every governance vote: they need the active key and go through the user's wallet only", async () => {
    const { deps, signer } = setup();
    for (const operation of [
      witnessVoteOperation("alice", "gtg", true),
      witnessVoteOperation("alice", "gtg", false),
      witnessProxyOperation("alice", "bob"),
      witnessProxyOperation("alice", null),
      proposalVoteOperation("alice", 373, true),
      proposalVoteOperation("alice", 373, false),
    ] as HiveOperation[]) {
      expect(isSignableOperation(operation)).toBe(false);
      await expect(signer.signAndBroadcast([operation], "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    }
    expect(deps.broadcast).not.toHaveBeenCalled();
  });
});

describe("reblogs in the allow-list (custom_json id follow)", () => {
  const reblog = (body: Record<string, unknown>, account = "alice") => customJson("follow", ["reblog", body], account);
  const BODY = { account: "alice", author: "bob", permlink: "a-post" };

  it("accepts exactly a reblog or its undo by the posting account", () => {
    expect(isSignableOperation(reblog(BODY))).toBe(true);
    expect(isSignableOperation(reblog({ ...BODY, delete: "delete" }))).toBe(true);
    expect(isSignableOperation(reblog({ account: "alice", author: "bob.two", permlink: "old_style.link" }))).toBe(true);
  });

  it.each([
    ["another account named in the body", reblog({ ...BODY, account: "mallory" })],
    ["the body names the poster but another account signs", reblog(BODY, "mallory")],
    ["one's own post", reblog({ ...BODY, author: "alice" })],
    ["an extra key", reblog({ ...BODY, app: "x" })],
    ["an extra key beside delete", reblog({ ...BODY, delete: "delete", app: "x" })],
    ["delete with another value", reblog({ ...BODY, delete: true })],
    ["delete as an empty string", reblog({ ...BODY, delete: "" })],
    ["a missing permlink", reblog({ account: "alice", author: "bob" })],
    ["a missing author", reblog({ account: "alice", permlink: "a-post" })],
    ["a missing account", reblog({ author: "bob", permlink: "a-post" })],
    ["an invalid author", reblog({ ...BODY, author: "Bob" })],
    ["a non-string author", reblog({ ...BODY, author: 7 })],
    ["an invalid permlink", reblog({ ...BODY, permlink: "Bad Link" })],
    ["an empty permlink", reblog({ ...BODY, permlink: "" })],
    ["a permlink over 256 characters", reblog({ ...BODY, permlink: "p".repeat(257) })],
    ["a body that is not an object", customJson("follow", ["reblog", ["alice", "bob", "a-post"]])],
    ["a third element", customJson("follow", ["reblog", BODY, {}])],
    ["the body alone, not in an array", customJson("follow", BODY)],
    ["another verb", customJson("follow", ["Reblog", BODY])],
    ["the reblog id front-ends also use (not allow-listed)", customJson("reblog", ["reblog", BODY])],
    ["active authority", ["custom_json", { required_auths: ["alice"], required_posting_auths: [], id: "follow", json: JSON.stringify(["reblog", BODY]) }] as HiveOperation],
    ["two posting accounts", ["custom_json", { required_auths: [], required_posting_auths: ["alice", "bob"], id: "follow", json: JSON.stringify(["reblog", BODY]) }] as HiveOperation],
    ["active and posting authority", ["custom_json", { required_auths: ["alice"], required_posting_auths: ["alice"], id: "follow", json: JSON.stringify(["reblog", BODY]) }] as HiveOperation],
  ])("refuses %s", (_, operation) => {
    expect(isSignableOperation(operation)).toBe(false);
  });

  it("signs a reblog only for the session's own account; the signature verifies against the app key", async () => {
    const { key, sent, signer, deps } = setup();
    const { txId } = await signer.signAndBroadcast([reblog(BODY)], "alice");
    expect(sent[0].operations).toEqual([reblog(BODY)]);
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
    await expect(signer.signAndBroadcast([reblog(BODY)], "bob")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).toHaveBeenCalledTimes(1);
  });

  it("leaves the follow shapes as they were", () => {
    expect(isSignableOperation(follow(["blog"]))).toBe(true);
    expect(isSignableOperation(follow([]))).toBe(true);
    expect(isSignableOperation(follow(["ignore"]))).toBe(false);
    expect(isSignableOperation(customJson("follow", ["follow", { ...BODY }]))).toBe(false);
  });
});

describe("profile updates in the allow-list", () => {
  const KEY = "STM6LLegbAgLAy28EHrffBVuANFWcFgmqRMW13wBmTExqFE9SCkg4";
  const AUTHORITY = { weight_threshold: 1, account_auths: [["hivebrapp", 1]], key_auths: [[KEY, 1]] };
  const metadata = JSON.stringify({ profile: { name: "Alice", version: 2 }, tokens: [{ symbol: "HIVE" }] });
  const update = (body: Record<string, unknown> = {}): HiveOperation => [
    "account_update2",
    { account: "alice", json_metadata: "", posting_json_metadata: metadata, extensions: [], ...body },
  ];
  const without = (key: string): HiveOperation => {
    const [name, body] = update();
    const rest: Record<string, unknown> = { ...body };
    delete rest[key];
    return [name, rest];
  };

  it("accepts the account's posting metadata alone: a JSON object with a profile object, within the cap", () => {
    expect(isSignableOperation(update())).toBe(true);
    expect(isSignableOperation(update({ posting_json_metadata: JSON.stringify({ profile: {} }) }))).toBe(true);
    const padded = JSON.stringify({ profile: { about: "a".repeat(MAX_POSTING_JSON_METADATA_BYTES - 40) } });
    expect(Buffer.byteLength(padded)).toBeLessThanOrEqual(MAX_POSTING_JSON_METADATA_BYTES);
    expect(isSignableOperation(update({ posting_json_metadata: padded }))).toBe(true);
  });

  it("refuses any key, authority or memo key change", () => {
    for (const extra of [{ owner: AUTHORITY }, { active: AUTHORITY }, { posting: AUTHORITY }, { memo_key: KEY }]) {
      expect(isSignableOperation(update(extra)), JSON.stringify(Object.keys(extra))).toBe(false);
    }
  });

  it("refuses a non-empty json_metadata, extensions, or any missing or extra key", () => {
    for (const operation of [
      update({ json_metadata: "{}" }),
      update({ json_metadata: JSON.stringify({ profile: { name: "x" } }) }),
      update({ json_metadata: null }),
      update({ extensions: [[0, {}]] }),
      update({ extensions: {} }),
      update({ app: "x" }),
      without("json_metadata"),
      without("extensions"),
      without("posting_json_metadata"),
      without("account"),
    ]) {
      expect(isSignableOperation(operation)).toBe(false);
    }
  });

  it("refuses posting metadata that is not a JSON object with a profile object, or over the cap", () => {
    const over = JSON.stringify({ profile: { about: "a".repeat(MAX_POSTING_JSON_METADATA_BYTES) } });
    for (const value of ["", "not json", "[]", "null", '"text"', "42", JSON.stringify({ tokens: [] }), JSON.stringify({ profile: "x" }), JSON.stringify({ profile: [] }), over, 7, null]) {
      expect(isSignableOperation(update({ posting_json_metadata: value })), String(value).slice(0, 30)).toBe(false);
    }
  });

  it("refuses a bad account name", () => {
    for (const account of ["Mallory", "a", "", 3, "alice-with-a-very-long-name"]) {
      expect(isSignableOperation(update({ account }))).toBe(false);
    }
  });

  it("signs an update only for the session's own account; the signature verifies against the app key", async () => {
    const { key, sent, signer } = setup();
    await signer.signAndBroadcast([update()], "alice");
    expect(sent[0].operations).toEqual([update()]);
    expect(transactionSigners(sent[0]).signers).toEqual([key.publicKey]);
    await expect(signer.signAndBroadcast([update()], "bob")).rejects.toMatchObject({ kind: "not-allowed" });
  });

  it("still refuses the posting authority change the Settings page sends with the active key", async () => {
    const { deps, signer } = setup();
    const grant: HiveOperation = ["account_update2", { account: "alice", posting: AUTHORITY, json_metadata: "", posting_json_metadata: "", extensions: [] }];
    await expect(signer.signAndBroadcast([grant], "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
  });
});

describe("signImageUpload", () => {
  const image = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
  /** The hoster's challenge, computed here independently of the code under test. */
  const challenge = (bytes: Uint8Array) => createHash("sha256").update("ImageSigningChallenge").update(bytes).digest();

  it("signs exactly sha256('ImageSigningChallenge' + bytes) for the app account; the signature recovers to the app key", () => {
    const { key, signer, deps } = setup();
    const { account, signature } = signer.signImageUpload(image);
    expect(account).toBe("hivebrapp");
    expect(signature).toMatch(/^[0-9a-f]{130}$/);
    expect(recoverFromDigest(challenge(image), signature)).toBe(key.publicKey);
    // hive-tx's own image signer (the hoster's reference) signs the same digest with the same key.
    expect(recoverFromDigest(challenge(image), referenceImageSignature(image, key.wif))).toBe(key.publicKey);
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("cannot be turned into a signature over a chosen digest: a transaction digest passed as bytes is hashed again", () => {
    const { key, signer } = setup();
    const digest = challenge(new Uint8Array([9, 9, 9]));
    const { signature } = signer.signImageUpload(digest);
    expect(recoverFromDigest(digest, signature)).not.toBe(key.publicKey);
    expect(recoverFromDigest(challenge(digest), signature)).toBe(key.publicKey);
  });

  it("refuses when signing is switched off, when uploads are switched off, without a key, and for an empty file", () => {
    expect(() => setup({ enabled: () => false }).signer.signImageUpload(image)).toThrow(new SignerError("switched-off"));
    expect(() => setup({ imageUploadEnabled: () => false }).signer.signImageUpload(image)).toThrow(new SignerError("image-upload-off"));
    expect(() => setup({ readKey: () => null }).signer.signImageUpload(image)).toThrow(new SignerError("not-configured"));
    expect(() => setup().signer.signImageUpload(new Uint8Array())).toThrow(new SignerError("not-allowed"));
  });

  it("leaves the transaction signer as it was: posting stays on when uploads are off", async () => {
    const { signer, sent } = setup({ imageUploadEnabled: () => false });
    await signer.signAndBroadcast([like()], "alice");
    expect(sent).toHaveLength(1);
  });
});

describe("the 3Speak reward split (one of the two comment_options this signer signs)", () => {
  const asset = "abc123xyz";
  const context = { issuedVideoAssets: [asset] };
  const video = { asset, thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 42 };
  const input = { mode: "create" as const, permlink: "my-trip-mjq3k2x1b4zq", title: "My trip", body: "Day one", tags: ["travel"], community: null, category: "travel", video };
  const publication = (author = "alice") => postOperations(author, input, "hivebr.app/0.1");
  type Body = Record<string, unknown>;
  /** The publication with its comment_options body changed by `change`. */
  const withOptions = (change: (options: Body) => Body) => {
    const [comment, [, options]] = publication();
    return [comment, ["comment_options", change(options as Body)]] as HiveOperation[];
  };
  const withSplit = (beneficiaries: unknown) => withOptions((options) => ({ ...options, extensions: [[0, { beneficiaries }]] }));
  /** The publication with its comment changed by `change` (body and metadata). */
  const withComment = (change: (comment: Body) => Body) => {
    const [[, comment], options] = publication();
    return [["comment", change(comment as Body)], options] as HiveOperation[];
  };
  const metadataOf = (comment: Body) => JSON.parse(comment.json_metadata as string) as Body & { video: Body & { info: Body } };

  it("accepts exactly the comment and its split, for an asset our server issued to that account", () => {
    expect(isSignableBatch(publication(), context)).toBe(true);
    const snap = snapOperations("alice", { container: "peak.snaps", containerPermlink: "snap-container-1", permlink: "re-peak-snaps-abc123", body: "", video }, "hivebr.app/0.1");
    expect(isSignableBatch(snap, context)).toBe(true);
  });

  it.each([
    ["other accounts", withSplit([{ account: "encoder.pay", weight: 100 }, { account: "mallory", weight: 1000 }])],
    ["other weights", withSplit([{ account: "encoder.pay", weight: 100 }, { account: "threespeakfund", weight: 1001 }])],
    ["an extra beneficiary", withSplit([{ account: "encoder.pay", weight: 100 }, { account: "mallory", weight: 1 }, { account: "threespeakfund", weight: 1000 }])],
    ["one missing", withSplit([{ account: "threespeakfund", weight: 1000 }])],
    ["no beneficiaries", withOptions((options) => ({ ...options, extensions: [] }))],
    ["unsorted", withSplit([{ account: "threespeakfund", weight: 1000 }, { account: "encoder.pay", weight: 100 }])],
    ["an extra key in an entry", withSplit([{ account: "encoder.pay", weight: 100, x: 1 }, { account: "threespeakfund", weight: 1000 }])],
    ["two extensions", withOptions((options) => ({ ...options, extensions: [...(options.extensions as unknown[]), [0, { beneficiaries: [] }]] }))],
    ["a lower max payout", withOptions((options) => ({ ...options, max_accepted_payout: "0.000 HBD" }))],
    ["another HBD share", withOptions((options) => ({ ...options, percent_hbd: 0 }))],
    ["votes off", withOptions((options) => ({ ...options, allow_votes: false }))],
    ["curation off", withOptions((options) => ({ ...options, allow_curation_rewards: false }))],
    ["an extra key", withOptions((options) => ({ ...options, extra: true }))],
    ["another permlink", withOptions((options) => ({ ...options, permlink: "another-post" }))],
    ["another author", withOptions((options) => ({ ...options, author: "bob" }))],
    ["without its comment", publication().slice(1)],
    ["options first", [...publication()].reverse()],
    ["batched with a second comment", [...publication(), publication()[0]]],
    ["the comment without the video block", withComment((comment) => ({ ...comment, json_metadata: JSON.stringify({ ...metadataOf(comment), video: undefined }) }))],
    ["another account's asset", withComment((comment) => {
      const metadata = metadataOf(comment);
      return { ...comment, json_metadata: JSON.stringify({ ...metadata, video: { ...metadata.video, url: `https://play.3speak.tv/embed?v=bob/${asset}`, info: { ...metadata.video.info, author: "bob" } } }) };
    })],
    ["a body not led by the player", withComment((comment) => ({ ...comment, body: `Hello\n\n${comment.body as string}` }))],
  ])("refuses the split with %s", (_, operations) => {
    expect(isSignableBatch(operations, context)).toBe(false);
  });

  it("refuses a post without a token record (no issued asset), and the split on an edit (the edit route passes none)", () => {
    expect(isSignableBatch(publication())).toBe(false);
    expect(isSignableBatch(publication(), { issuedVideoAssets: ["other-asset"] })).toBe(false);
    const edit = postOperations("alice", { ...input, mode: "edit" }, "hivebr.app/0.1");
    expect(edit).toHaveLength(1);
    expect(isSignableBatch([...edit, publication()[1]])).toBe(false);
  });

  it("signs the pair with the app key for the named account, and refuses it for another account", async () => {
    const { key, deps, sent, signer } = setup();
    await expect(signer.signAndBroadcast(publication(), "bob", context)).rejects.toMatchObject({ kind: "not-allowed" });
    await expect(signer.signAndBroadcast(publication(), "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
    const { txId } = await signer.signAndBroadcast(publication(), "alice", context);
    expect(sent[0].operations.map(([name]) => name)).toEqual(["comment", "comment_options"]);
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
  });
});

describe("cross-posts (the declined payout: the other comment_options this signer signs)", () => {
  const original = { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-111" };
  const context = { crossPost: { original, community: "hive-222" } };
  const input = { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-222", message: "Worth a read" };
  const crossPost = (author = "alice", change: Partial<typeof input> = {}) => crossPostOperations(author, { ...input, ...change }, "hivebr.app/0.1") as HiveOperation[];
  type Body = Record<string, unknown>;
  const withComment = (change: (comment: Body) => Body) => {
    const [[, comment], options] = crossPost();
    return [["comment", change(comment as Body)], options] as HiveOperation[];
  };
  const withOptions = (change: (options: Body) => Body) => {
    const [comment, [, options]] = crossPost();
    return [comment, ["comment_options", change(options as Body)]] as HiveOperation[];
  };
  const withMetadata = (change: (metadata: Body) => Body) =>
    withComment((comment) => ({ ...comment, json_metadata: JSON.stringify(change(JSON.parse(comment.json_metadata as string) as Body)) }));

  it("accepts exactly the convention's pair for the checked original, with or without a message, own post or another's", () => {
    expect(isSignableBatch(crossPost(), context)).toBe(true);
    expect(isSignableBatch(crossPost("alice", { message: "" }), context)).toBe(true);
    expect(isSignableBatch(crossPost("bob"), context)).toBe(true);
  });

  it("writes what Ecency and PeakD write", () => {
    const [[, comment], [, options]] = crossPost();
    expect(comment).toEqual({
      parent_author: "",
      parent_permlink: "hive-222",
      author: "alice",
      permlink: "my-trip-hive-222",
      title: "My trip",
      body: "This is a cross post of [@bob/my-trip](/@bob/my-trip) by @alice.<br><br>Worth a read",
      json_metadata: JSON.stringify({ app: "hivebr.app/0.1", tags: ["cross-post"], original_author: "bob", original_permlink: "my-trip" }),
    });
    expect(options).toEqual({ author: "alice", permlink: "my-trip-hive-222", max_accepted_payout: "0.000 HBD", percent_hbd: 10000, allow_votes: true, allow_curation_rewards: false, extensions: [] });
  });

  it("refuses it without the signing DAL's check, for another original or another community", () => {
    expect(isSignableBatch(crossPost())).toBe(false);
    expect(isSignableBatch(crossPost(), { crossPost: { original: { ...original, permlink: "other" }, community: "hive-222" } })).toBe(false);
    expect(isSignableBatch(crossPost(), { crossPost: { original: { ...original, author: "carol" }, community: "hive-222" } })).toBe(false);
    expect(isSignableBatch(crossPost(), { crossPost: { original, community: "hive-333" } })).toBe(false);
    expect(isSignableBatch(crossPost(), { crossPost: { original: { ...original, title: "Edited" }, community: "hive-222" } })).toBe(false);
    // Into the original's own community, even if a caller said so.
    expect(isSignableBatch(crossPost(), { crossPost: { original: { ...original, community: "hive-222" }, community: "hive-222" } })).toBe(false);
  });

  it.each([
    ["a payout", withOptions((options) => ({ ...options, max_accepted_payout: "1000000.000 HBD" }))],
    ["a tiny payout", withOptions((options) => ({ ...options, max_accepted_payout: "0.001 HBD" }))],
    ["another HBD share", withOptions((options) => ({ ...options, percent_hbd: 0 }))],
    ["votes off", withOptions((options) => ({ ...options, allow_votes: false }))],
    ["curation on", withOptions((options) => ({ ...options, allow_curation_rewards: true }))],
    ["a beneficiary", withOptions((options) => ({ ...options, extensions: [[0, { beneficiaries: [{ account: "mallory", weight: 10000 }] }]] }))],
    ["an extra options key", withOptions((options) => ({ ...options, extra: 1 }))],
    ["options for another permlink", withOptions((options) => ({ ...options, permlink: "my-trip" }))],
    ["options for another author", withOptions((options) => ({ ...options, author: "bob" }))],
    ["the options alone", crossPost().slice(1)],
    ["the comment alone", crossPost().slice(0, 1)],
    ["options first", [...crossPost()].reverse()],
    ["a third operation", [...crossPost(), like()]],
    ["a reply", withComment((comment) => ({ ...comment, parent_author: "bob", parent_permlink: "my-trip" }))],
    ["a plain category", withComment((comment) => ({ ...comment, parent_permlink: "travel" }))],
    ["another permlink", withComment((comment) => ({ ...comment, permlink: "something-else" }))],
    ["the original's permlink (an edit of a post with it)", withComment((comment) => ({ ...comment, permlink: "my-trip" }))],
    ["another title", withComment((comment) => ({ ...comment, title: "Buy now" }))],
    ["a free body", withComment((comment) => ({ ...comment, body: "Buy now" }))],
    ["a lead for another account", withComment((comment) => ({ ...comment, body: "This is a cross post of [@bob/my-trip](/@bob/my-trip) by @carol." }))],
    ["a lead naming another post", withComment((comment) => ({ ...comment, body: "This is a cross post of [@bob/other](/@bob/other) by @alice." }))],
    ["text before the lead", withComment((comment) => ({ ...comment, body: `Hi ${comment.body as string}` }))],
    ["text glued to the lead", withComment((comment) => ({ ...comment, body: "This is a cross post of [@bob/my-trip](/@bob/my-trip) by @alice.Buy" }))],
    ["a blank message", withComment((comment) => ({ ...comment, body: "This is a cross post of [@bob/my-trip](/@bob/my-trip) by @alice.<br><br>  " }))],
    ["a long message", withComment((comment) => ({ ...comment, body: `This is a cross post of [@bob/my-trip](/@bob/my-trip) by @alice.<br><br>${"x".repeat(2001)}` }))],
    ["an extra metadata key", withMetadata((metadata) => ({ ...metadata, image: ["https://x.example/a.jpg"] }))],
    ["the community as a tag", withMetadata((metadata) => ({ ...metadata, tags: ["cross-post", "hive-222"] }))],
    ["no cross-post tag", withMetadata((metadata) => ({ ...metadata, tags: ["travel"] }))],
    ["another original in the metadata", withMetadata((metadata) => ({ ...metadata, original_permlink: "other" }))],
    ["no app", withMetadata((metadata) => ({ ...metadata, app: "" }))],
    ["an extra comment key", withComment((comment) => ({ ...comment, extra: 1 }))],
  ])("refuses %s", (_, operations) => {
    expect(isSignableBatch(operations as HiveOperation[], context)).toBe(false);
  });

  it("does not let the check loosen anything else: no root post with cross-post metadata, no 3Speak split", () => {
    expect(isSignableOperation(crossPost()[0])).toBe(false);
    const video = { asset: "abc123xyz", thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 42 };
    const post = postOperations("alice", { mode: "create", permlink: "my-trip-mjq3k2x1b4zq", title: "My trip", body: "Day one", tags: ["travel"], community: null, category: "travel", video }, "hivebr.app/0.1");
    expect(isSignableBatch(post, context)).toBe(false);
  });

  it("signs the pair for the named account only", async () => {
    const { key, deps, sent, signer } = setup();
    await expect(signer.signAndBroadcast(crossPost(), "bob", context)).rejects.toMatchObject({ kind: "not-allowed" });
    await expect(signer.signAndBroadcast(crossPost(), "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
    const { txId } = await signer.signAndBroadcast(crossPost(), "alice", context);
    expect(sent[0].operations.map(([name]) => name)).toEqual(["comment", "comment_options"]);
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
  });
});

describe("the author's own reblog after a new community post (the one reblog of one's own post this signer signs)", () => {
  const APP = "hivebr.app/0.1";
  const asset = "abc123xyz";
  const video = { asset, thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 42 };
  const input = { mode: "create" as const, permlink: "my-trip-mjq3k2x1b4zq", title: "My trip", body: "Day one", tags: ["travel"], community: "hive-193552", category: "hive-193552", showOnBlog: true };
  const context = { newRootPost: true };
  const post = (author = "alice", change: Record<string, unknown> = {}) => postOperations(author, { ...input, ...change }, APP) as HiveOperation[];
  const reblogOf = (account: string, body: unknown, id = "follow", posting: unknown = [account]): HiveOperation => [
    "custom_json",
    { required_auths: [], required_posting_auths: posting, id, json: JSON.stringify(body) },
  ];
  const own = (change: Record<string, unknown> = {}) => reblogOf("alice", ["reblog", { account: "alice", author: "alice", permlink: input.permlink, ...change }]);
  /** The post's comment (and options) followed by `last` instead of its own reblog. */
  const ending = (last: HiveOperation, operations = post()) => [...operations.slice(0, -1), last];

  it("accepts a new community post followed by exactly its author's own reblog, with or without the 3Speak split", () => {
    expect(post().map(([name]) => name)).toEqual(["comment", "custom_json"]);
    expect(isSignableBatch(post(), context)).toBe(true);
    const withVideo = post("alice", { video });
    expect(withVideo.map(([name]) => name)).toEqual(["comment", "comment_options", "custom_json"]);
    expect(isSignableBatch(withVideo, { ...context, issuedVideoAssets: [asset] })).toBe(true);
  });

  it("refuses it without the new-post check: an edit, any other action, or no context", () => {
    expect(isSignableBatch(post())).toBe(false);
    expect(isSignableBatch(post(), { issuedVideoAssets: [asset] })).toBe(false);
    expect(isSignableBatch(post(), { newRootPost: false })).toBe(false);
    // The 3Speak split still needs its own asset check.
    expect(isSignableBatch(post("alice", { video }), context)).toBe(false);
  });

  it.each([
    ["a blog post (no community)", () => [postOperations("alice", { ...input, community: null, category: "travel", showOnBlog: false }, APP)[0], own()]],
    ["a reply", () => [["comment", { ...(post()[0][1] as Record<string, unknown>), parent_author: "bob", parent_permlink: "hive-193552" }], own()] as HiveOperation[]],
    ["another permlink", () => ending(own({ permlink: "another-post" }))],
    ["in another account's name", () => ending(reblogOf("alice", ["reblog", { account: "bob", author: "alice", permlink: input.permlink }]))],
    ["signed by another account", () => ending(reblogOf("bob", ["reblog", { account: "alice", author: "alice", permlink: input.permlink }]))],
    ["two posting auths", () => ending(reblogOf("alice", ["reblog", { account: "alice", author: "alice", permlink: input.permlink }], "follow", ["alice", "bob"]))],
    ["an active auth", () => ending(["custom_json", { ...(own()[1] as Record<string, unknown>), required_auths: ["alice"] }])],
    ["an undo", () => ending(own({ delete: "delete" }))],
    ["an extra key", () => ending(own({ app: "x" }))],
    ["the id reblog", () => ending(reblogOf("alice", ["reblog", { account: "alice", author: "alice", permlink: input.permlink }], "reblog"))],
    ["a follow instead", () => ending(reblogOf("alice", ["follow", { follower: "alice", following: "alice", what: ["blog"] }]))],
    ["before the comment", () => [...post()].reverse()],
    ["alone", () => post().slice(1)],
    ["twice", () => [...post(), own()]],
    ["with a third operation", () => [post()[0], like(), own()]],
    ["after a cross-post's options", () => [...crossPostOperations("alice", { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-222", message: "" }, APP), reblogOf("alice", ["reblog", { account: "alice", author: "alice", permlink: "my-trip-hive-222" }])] as HiveOperation[]],
  ])("refuses the own reblog %s", (_, operations) => {
    expect(isSignableBatch(operations(), { ...context, issuedVideoAssets: [asset] })).toBe(false);
  });

  it("leaves a reblog of someone else's post to the general rules, with or without the check (unchanged)", () => {
    const others = ending(own({ author: "bob" }));
    expect(isSignableBatch(others)).toBe(true);
    expect(isSignableBatch(others, context)).toBe(true);
  });

  it("does not loosen anything else: a reblog of one's own post alone or with a vote stays refused", () => {
    expect(isSignableOperation(own())).toBe(false);
    expect(isSignableBatch([own()], context)).toBe(false);
    expect(isSignableBatch([["vote", { voter: "alice", author: "alice", permlink: input.permlink, weight: 10000 }], own()], context)).toBe(false);
  });

  it("signs the post and its own reblog in one transaction, for the named account only", async () => {
    const { key, deps, sent, signer } = setup();
    await expect(signer.signAndBroadcast(post(), "bob", context)).rejects.toMatchObject({ kind: "not-allowed" });
    await expect(signer.signAndBroadcast(post(), "alice")).rejects.toMatchObject({ kind: "not-allowed" });
    expect(deps.broadcast).not.toHaveBeenCalled();
    const { txId } = await signer.signAndBroadcast(post(), "alice", context);
    expect(sent[0].operations.map(([name]) => name)).toEqual(["comment", "custom_json"]);
    expect(transactionSigners(sent[0])).toEqual({ signers: [key.publicKey], txId });
  });
});

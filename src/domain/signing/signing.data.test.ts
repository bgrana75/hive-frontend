import { beforeEach, describe, expect, it, vi } from "vitest";

import { testServerSession, testSession } from "@/test/app-providers";
import { createFakeDb, type FakeDb } from "@/test/fake-db";

/**
 * The signing DAL: the order of its checks, the audit row of every attempt, and how signer
 * refusals reach the browser. The signer gateway is replaced (its own tests sign for real with
 * generated keys: src/server/signer/signer.test.ts).
 */

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  status: "ready" as string,
  authority: "granted" as "granted" | "missing",
  authorityFails: false,
  limited: new Set<string>(),
  invalidated: [] as string[],
  signAndBroadcast: vi.fn(),
  publishable: vi.fn(async (account: string, asset: string, mode: string) => {
    void [account, asset, mode];
    return false;
  }),
  crossPostCheck: vi.fn(async (account: string, input: { author: string; permlink: string }): Promise<unknown> => {
    void account;
    return { ok: true, original: { author: input.author, permlink: input.permlink, title: "My trip", community: "hive-111" } };
  }),
}));

vi.mock("@/server/db", () => ({ getDb: () => state.db, isDbConfigured: () => true }));
vi.mock("@/server/signer", () => {
  class SignerError extends Error {
    constructor(
      readonly kind: string,
      readonly txId: string | null = null,
    ) {
      super(kind);
    }
  }
  return { signer: { status: () => state.status, signAndBroadcast: state.signAndBroadcast }, SignerError };
});
vi.mock("@/domain/app-authority/app-authority.data", () => ({
  getAppAuthorityStatus: async () => {
    if (state.authorityFails) throw new Error("no node");
    return state.authority;
  },
  invalidateAppAuthority: (account: string) => void state.invalidated.push(account),
}));
vi.mock("@/domain/media/video-upload.data", () => ({ isPublishableVideo: state.publishable }));
vi.mock("@/domain/cross-post/cross-post.data", () => ({ checkCrossPostFor: state.crossPostCheck }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string) => (state.limited.has(bucket) ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true }),
}));

const { signForUser, isServerSigningReady } = await import("./signing.data");
const { SignerError } = await import("@/server/signer");
const { buildPostingOperations, SIGNING_ACTIONS, SIGNING_BUILDERS } = await import("./signing");

const intents = [{ author: "bob", permlink: "post", action: "like" as const }];
const TX = "a".repeat(40);

beforeEach(() => {
  state.db = createFakeDb();
  state.status = "ready";
  state.authority = "granted";
  state.authorityFails = false;
  state.limited.clear();
  state.invalidated = [];
  state.signAndBroadcast.mockReset();
  state.signAndBroadcast.mockResolvedValue({ txId: TX });
  state.publishable.mockClear();
  state.publishable.mockResolvedValue(false);
  state.db.accountLink.rows.push({ googleSub: "g-1", account: "alice", emailNormalised: "alice@example.com" });
});

const audits = () => state.db.signingAudit.rows.map(({ outcome, reason, txId, action, account }) => ({ account, action, outcome, reason, txId }));

describe("signForUser", () => {
  it("builds the operations for the session's account, signs, and audits the broadcast", async () => {
    expect(await signForUser(testServerSession("alice"), "like", { intents })).toEqual({ ok: true, txId: TX });
    const [operations] = state.signAndBroadcast.mock.calls[0];
    expect(operations).toEqual([
      ["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "like", json: expect.stringContaining('"author":"bob"') }],
    ]);
    expect(audits()).toEqual([{ account: "alice", action: "like", outcome: "broadcast", reason: null, txId: TX }]);
    expect(state.db.signingAudit.rows[0].detail).toEqual({ intents });
  });

  it("refuses invalid input without signing", async () => {
    for (const input of [{ intents: [] }, { intents: [{ author: "Bob!", permlink: "p", action: "like" }] }, { intents: Array(6).fill(intents[0]) }, null]) {
      expect(await signForUser(testServerSession(), "like", input)).toEqual({ ok: false, error: "invalid-input" });
    }
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
    expect(audits().every((row) => row.outcome === "refused" && row.reason === "invalid-input")).toBe(true);
  });

  it("refuses a wallet session and a Google session whose account is no longer linked", async () => {
    expect(await signForUser(testSession("alice"), "like", { intents })).toEqual({ ok: false, error: "not-linked" });
    state.db.accountLink.rows.length = 0;
    expect(await signForUser(testServerSession("alice"), "like", { intents })).toEqual({ ok: false, error: "not-linked" });
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("refuses while the kill switch is on or the key is missing", async () => {
    for (const status of ["switched-off", "not-configured", "invalid-key"]) {
      state.status = status;
      expect(isServerSigningReady()).toBe(false);
      expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "server-signing-off" });
    }
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("refuses without the app account's authority, and when the chain cannot be asked", async () => {
    state.authority = "missing";
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "authority-missing" });
    state.authorityFails = true;
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "unavailable" });
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("applies the per-account and the global rate limit", async () => {
    state.limited.add("serverSignAccount");
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "rate-limited" });
    state.limited.clear();
    state.limited.add("serverSignGlobal");
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "rate-limited" });
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("maps the chain's refusals, audits them, and refreshes the authority cache when it was revoked", async () => {
    state.signAndBroadcast.mockRejectedValueOnce(new SignerError("rc-exhausted", TX));
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "rc-exhausted" });
    state.signAndBroadcast.mockRejectedValueOnce(new SignerError("authority-missing", TX));
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "authority-missing" });
    expect(state.invalidated).toEqual(["alice"]);
    state.signAndBroadcast.mockRejectedValueOnce(new SignerError("unavailable"));
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "unavailable" });
    state.signAndBroadcast.mockRejectedValueOnce(new Error("boom"));
    expect(await signForUser(testServerSession(), "like", { intents })).toEqual({ ok: false, error: "unavailable" });
    expect(audits()).toEqual([
      { account: "alice", action: "like", outcome: "failed", reason: "rc-exhausted", txId: TX },
      { account: "alice", action: "like", outcome: "failed", reason: "authority-missing", txId: TX },
      { account: "alice", action: "like", outcome: "refused", reason: "unavailable", txId: null },
      { account: "alice", action: "like", outcome: "refused", reason: "unavailable", txId: null },
    ]);
  });
});

describe("every posting action, both routes", () => {
  const root = { author: "bob", permlink: "post" };
  const inputs = {
    like: { intents },
    vote: { author: "bob", permlink: "post", weight: -2_500 },
    comment: { mode: "create", parentAuthor: "bob", parentPermlink: "post", permlink: "re-bob-abc123", body: "Hello @carol", root },
    snap: { container: "peak.snaps", containerPermlink: "snap-container-1797900480", permlink: "re-peak-snaps-abc123", body: "Hello #hive", community: "hive-193552" },
    deleteComment: { permlink: "re-bob-abc123", root },
    follow: { following: "bob", follow: true },
    reblog: { author: "bob", permlink: "post", reblog: true },
    crossPost: { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-193552", message: "Worth a read" },
    community: { community: "hive-193552", subscribe: false },
    post: { mode: "create", permlink: "my-trip-mjq3k2x1b4zq", title: "My trip", body: "Photos ![x](https://i.example/a.jpg)", tags: ["travel"], community: "hive-193552", category: "hive-193552" },
    editPost: { mode: "edit", permlink: "my-trip-mjq3k2x1b4zq", title: "My trip (edited)", body: "Fixed", tags: ["travel", "photo"], community: null, category: "travel" },
    claimRewards: { rewardHive: "0.000 HIVE", rewardHbd: "1.204 HBD", rewardVests: "5811.402215 VESTS" },
    updateProfile: {
      fields: { name: "Alice", about: "Hi", location: "", website: "https://alice.example", profileImage: "https://images.hive.blog/a.jpg", coverImage: "" },
      base: '{"profile":{"name":"Old","pinned":"x"},"tokens":[1]}',
      reset: false,
    },
  } as const;

  it("covers every registry entry", () => {
    expect(Object.keys(inputs).sort()).toEqual([...SIGNING_ACTIONS].sort());
  });

  it.each(Object.entries(inputs))("%s: the server signs byte-for-byte what the wallet route builds", async (action, input) => {
    const wallet = buildPostingOperations("alice", action as keyof typeof inputs, input);
    expect(wallet).not.toBeNull();
    expect(await signForUser(testServerSession("alice"), action as keyof typeof inputs, input)).toEqual({ ok: true, txId: TX });
    const [signed] = state.signAndBroadcast.mock.calls.at(-1) as [unknown];
    expect(JSON.stringify(signed)).toBe(JSON.stringify(wallet));
  });

  it("names the session's account to the signer, which refuses operations for anyone else", async () => {
    await signForUser(testServerSession("alice"), "post", inputs.post);
    expect(state.signAndBroadcast.mock.calls.at(-1)?.[1]).toBe("alice");
  });

  it("refuses a post sent as an edit and an edit sent as a new post", async () => {
    expect(await signForUser(testServerSession("alice"), "post", inputs.editPost)).toEqual({ ok: false, error: "invalid-input" });
    expect(await signForUser(testServerSession("alice"), "editPost", inputs.post)).toEqual({ ok: false, error: "invalid-input" });
  });

  it("builds from the validated input only: extra fields (an attacker's operations) are ignored", async () => {
    const forged = { ...inputs.vote, voter: "mallory", operations: [["transfer", { from: "alice", to: "mallory" }]] };
    await signForUser(testServerSession("alice"), "vote", forged);
    const [signed] = state.signAndBroadcast.mock.calls.at(-1) as [unknown];
    expect(signed).toEqual([["vote", { voter: "alice", author: "bob", permlink: "post", weight: -2_500 }]]);
  });

  it("checks each action's own limits before signing", async () => {
    for (const [action, input] of Object.entries(inputs)) {
      const limits = SIGNING_BUILDERS[action as keyof typeof inputs].limits;
      if (limits.length === 0) continue;
      state.limited.add(limits[0]);
      expect(await signForUser(testServerSession("alice"), action as keyof typeof inputs, input)).toEqual({ ok: false, error: "rate-limited" });
      state.limited.clear();
    }
  });

  it("passes the chain's rule through when the chain refuses (vote changes used up, too soon …)", async () => {
    state.signAndBroadcast.mockRejectedValueOnce(Object.assign(new SignerError("rejected"), { rule: "vote-changes-exhausted" }));
    expect(await signForUser(testServerSession("alice"), "vote", inputs.vote)).toEqual({ ok: false, error: "vote-changes-exhausted" });
  });
});

describe("signForUser with a 3Speak upload", () => {
  const video = { asset: "abc123", thumbnail: null, duration: 30 };
  const snap = { container: "peak.snaps", containerPermlink: "snap-container-1", permlink: "re-peak-snaps-abc123", body: "Hi", video };
  const post = { mode: "create", permlink: "my-trip-mjq3k2x1b4zq", title: "T", body: "B", tags: ["travel"], community: null, category: "travel", video } as const;

  it("refuses, without signing, a post naming an asset our record does not confirm for this account and kind", async () => {
    expect(await signForUser(testServerSession("alice"), "snap", snap)).toEqual({ ok: false, error: "invalid-input" });
    expect(state.publishable).toHaveBeenCalledWith("alice", "abc123", "short");
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("passes the confirmed asset to the signer with the comment and its reward split", async () => {
    state.publishable.mockResolvedValue(true);
    expect(await signForUser(testServerSession("alice"), "post", post)).toEqual({ ok: true, txId: TX });
    expect(state.publishable).toHaveBeenCalledWith("alice", "abc123", "long");
    const [operations, account, context] = state.signAndBroadcast.mock.calls[0];
    expect((operations as [string][]).map(([name]) => name)).toEqual(["comment", "comment_options"]);
    expect(account).toBe("alice");
    expect(context).toEqual({ issuedVideoAssets: ["abc123"], newRootPost: true });
  });

  it("never asks for the record on an edit, and sends no reward split", async () => {
    expect(await signForUser(testServerSession("alice"), "editPost", { ...post, mode: "edit" })).toEqual({ ok: true, txId: TX });
    expect(state.publishable).not.toHaveBeenCalled();
    const [operations, , context] = state.signAndBroadcast.mock.calls[0];
    expect((operations as [string][]).map(([name]) => name)).toEqual(["comment"]);
    expect(context).toEqual({});
  });
});

describe("signForUser with a cross-post", () => {
  const input = { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-222", message: "" };

  it("passes the checked original and the community to the signer with the pair", async () => {
    expect(await signForUser(testServerSession("alice"), "crossPost", input)).toEqual({ ok: true, txId: TX });
    expect(state.crossPostCheck).toHaveBeenCalledWith("alice", input);
    const [operations, account, context] = state.signAndBroadcast.mock.calls.at(-1) as [[string][], string, unknown];
    expect(operations.map(([name]) => name)).toEqual(["comment", "comment_options"]);
    expect(account).toBe("alice");
    expect(context).toEqual({ crossPost: { original: { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-111" }, community: "hive-222" } });
  });

  it("refuses, without signing, what the check refuses", async () => {
    state.signAndBroadcast.mockClear();
    state.crossPostCheck.mockResolvedValueOnce({ ok: false, problem: "already-cross-posted" });
    expect(await signForUser(testServerSession("alice"), "crossPost", input)).toEqual({ ok: false, error: "invalid-input" });
    expect(state.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("never asks it for other actions", async () => {
    state.crossPostCheck.mockClear();
    await signForUser(testServerSession("alice"), "vote", { author: "bob", permlink: "post", weight: 100 });
    expect(state.crossPostCheck).not.toHaveBeenCalled();
  });
});

describe("signForUser with a community post shown on the author's blog", () => {
  const post = { mode: "create", permlink: "my-trip-mjq3k2x1b4zq", title: "T", body: "B", tags: ["travel"], community: "hive-193552", category: "hive-193552", showOnBlog: true } as const;

  it("sends the comment and the author's own reblog in one transaction, telling the signer it is a new post", async () => {
    expect(await signForUser(testServerSession("alice"), "post", post)).toEqual({ ok: true, txId: TX });
    const [operations, account, context] = state.signAndBroadcast.mock.calls[0] as [[string, Record<string, unknown>][], string, unknown];
    expect(operations.map(([name]) => name)).toEqual(["comment", "custom_json"]);
    expect(JSON.parse(operations[1][1].json as string)).toEqual(["reblog", { account: "alice", author: "alice", permlink: post.permlink }]);
    expect(account).toBe("alice");
    expect(context).toEqual({ newRootPost: true });
  });

  it("never tells the signer so for an edit, and an edit cannot ask for the blog", async () => {
    expect(await signForUser(testServerSession("alice"), "editPost", { ...post, mode: "edit", showOnBlog: false })).toEqual({ ok: true, txId: TX });
    expect(state.signAndBroadcast.mock.calls[0][2]).toEqual({});
    expect(await signForUser(testServerSession("alice"), "editPost", { ...post, mode: "edit" })).toEqual({ ok: false, error: "invalid-input" });
  });
});

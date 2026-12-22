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
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string) => (state.limited.has(bucket) ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true }),
}));

const { signForUser, isServerSigningReady } = await import("./signing.data");
const { SignerError } = await import("@/server/signer");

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

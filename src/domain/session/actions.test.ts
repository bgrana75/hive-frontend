import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/**
 * The Server Action guards: input validation, origin, rate limits, and the account always coming
 * from the session. The data layer is replaced; its own tests are session.data.test.ts.
 */

const m = vi.hoisted(() => ({
  sameOrigin: true,
  ip: "203.0.113.7",
  limited: new Set<string>(),
  issueChallenge: vi.fn(),
  verifyChallenge: vi.fn(),
  createWalletSession: vi.fn(),
  authorizeAction: vi.fn(),
  endSession: vi.fn(),
  endAllSessions: vi.fn(),
  currentSessionOwner: vi.fn(),
  recordPendingLikes: vi.fn(),
  hits: [] as string[],
}));

vi.mock("@/server/request", () => ({ isSameOrigin: async () => m.sameOrigin, clientIp: async () => m.ip }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string, subject: string) => {
    m.hits.push(`${bucket}:${subject}`);
    return m.limited.has(bucket) ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true };
  },
}));
vi.mock("./challenge.data", () => ({ issueChallenge: m.issueChallenge, verifyChallenge: m.verifyChallenge }));
vi.mock("./session.data", () => ({
  createWalletSession: m.createWalletSession,
  authorizeAction: m.authorizeAction,
  endSession: m.endSession,
  endAllSessions: m.endAllSessions,
  currentSessionOwner: m.currentSessionOwner,
  getViewerForClient: vi.fn(),
}));
vi.mock("@/domain/like/like-viewer.data", () => ({ recordPendingLikes: m.recordPendingLikes }));

const { startWalletLogin, completeWalletLogin, logoutEverywhere } = await import("./session.actions");
const { recordLikes } = await import("@/domain/like/like.actions");

beforeEach(() => {
  vi.clearAllMocks();
  m.sameOrigin = true;
  m.limited.clear();
  m.hits.length = 0;
  m.issueChallenge.mockResolvedValue({ ok: true, message: "sign me", expiresAt: new Date() });
  m.verifyChallenge.mockResolvedValue({ ok: true, account: "alice", publicKey: "STM…" });
  m.createWalletSession.mockResolvedValue(testSession("alice"));
  m.authorizeAction.mockResolvedValue({ ok: true, session: testSession("alice") });
});

describe("startWalletLogin", () => {
  it("normalises the name, rate-limits by IP and account, and returns the text to sign", async () => {
    expect(await startWalletLogin({ account: " @Alice ", provider: "keychain" })).toEqual({ success: true, data: { message: "sign me" } });
    expect(m.issueChallenge).toHaveBeenCalledWith("login", "alice");
    expect(m.hits).toEqual(["loginChallengeIp:ip:203.0.113.7", "loginChallengeAccount:account:alice"]);
  });

  it("refuses unknown providers, cross-origin calls and callers over the limit", async () => {
    expect(await startWalletLogin({ account: "alice", provider: "hivesigner" })).toMatchObject({ success: false, error: "invalid-account" });
    m.sameOrigin = false;
    expect(await startWalletLogin({ account: "alice", provider: "keychain" })).toEqual({ success: false, error: "forbidden-origin" });
    m.sameOrigin = true;
    m.limited.add("loginChallengeAccount");
    expect(await startWalletLogin({ account: "alice", provider: "keychain" })).toEqual({ success: false, error: "rate-limited" });
    expect(m.issueChallenge).not.toHaveBeenCalled();
  });

  it("never throws: an outage is 'unavailable'", async () => {
    m.issueChallenge.mockRejectedValue(new Error("no node answered"));
    expect(await startWalletLogin({ account: "alice", provider: "keychain" })).toEqual({ success: false, error: "unavailable" });
  });
});

describe("completeWalletLogin", () => {
  it("creates the session for the account in the challenge, not one from the client", async () => {
    const result = await completeWalletLogin({ signature: "ab", provider: "hiveauth" });
    expect(result).toEqual({ success: true, data: testSession("alice") });
    expect(m.verifyChallenge).toHaveBeenCalledWith("login", "ab");
    expect(m.createWalletSession).toHaveBeenCalledWith("alice", "hiveauth");
  });

  it("passes verification errors through and creates no session", async () => {
    m.verifyChallenge.mockResolvedValue({ ok: false, error: "used" });
    expect(await completeWalletLogin({ signature: "ab", provider: "keychain" })).toEqual({ success: false, error: "used" });
    expect(m.createWalletSession).not.toHaveBeenCalled();
  });

  it("is rate-limited per IP and refuses cross-origin calls", async () => {
    m.limited.add("loginAttemptIp");
    expect(await completeWalletLogin({ signature: "ab", provider: "keychain" })).toEqual({ success: false, error: "rate-limited" });
    m.sameOrigin = false;
    expect(await completeWalletLogin({ signature: "ab", provider: "keychain" })).toEqual({ success: false, error: "forbidden-origin" });
    expect(m.verifyChallenge).not.toHaveBeenCalled();
  });
});

describe("logoutEverywhere", () => {
  it("needs a session and ends the session's own account (and its Google sign-in) only", async () => {
    m.endAllSessions.mockResolvedValue(3);
    m.currentSessionOwner.mockResolvedValue({ account: "alice", googleSub: "g-1" });
    expect(await logoutEverywhere()).toEqual({ success: true, data: { ended: 3 } });
    expect(m.endAllSessions).toHaveBeenCalledWith({ account: "alice", googleSub: "g-1" });
    m.currentSessionOwner.mockResolvedValue(null);
    expect(await logoutEverywhere()).toEqual({ success: false, error: "not-logged-in" });
    m.sameOrigin = false;
    expect(await logoutEverywhere()).toEqual({ success: false, error: "forbidden-origin" });
  });
});

describe("recordLikes", () => {
  const intents = [{ author: "bob", permlink: "post", action: "like" }];

  it("records for the session's account, rate-limited per account", async () => {
    expect(await recordLikes({ intents, txId: "a".repeat(40) })).toEqual({ success: true, data: undefined });
    expect(m.recordPendingLikes).toHaveBeenCalledWith("alice", intents, "a".repeat(40));
    expect(m.hits).toEqual(["likeRecord:account:alice"]);
  });

  it("refuses bad input: unknown actions, invalid names, too many items, malformed tx ids", async () => {
    for (const input of [
      { intents: [{ author: "bob", permlink: "post", action: "dislike" }], txId: null },
      { intents: [{ author: "Bob!", permlink: "post", action: "like" }], txId: null },
      { intents: Array.from({ length: 6 }, (_, i) => ({ author: "bob", permlink: `p${i}`, action: "like" })), txId: null },
      { intents, txId: "not-a-tx" },
      { intents: [], txId: null },
    ]) {
      expect(await recordLikes(input)).toEqual({ success: false, error: "invalid-input" });
    }
    expect(m.recordPendingLikes).not.toHaveBeenCalled();
  });

  it("refuses without a session or over the limit", async () => {
    m.authorizeAction.mockResolvedValueOnce({ ok: false, error: "forbidden-origin" });
    expect(await recordLikes({ intents, txId: null })).toEqual({ success: false, error: "forbidden-origin" });
    m.limited.add("likeRecord");
    expect(await recordLikes({ intents, txId: null })).toEqual({ success: false, error: "rate-limited" });
    expect(m.recordPendingLikes).not.toHaveBeenCalled();
  });
});

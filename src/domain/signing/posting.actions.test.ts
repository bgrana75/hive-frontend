import { beforeEach, describe, expect, it, vi } from "vitest";

import { testServerSession, testSession } from "@/test/app-providers";

/**
 * The two generic posting Server Actions: input validated against the action's registry entry,
 * origin and session first, the account always from the session, the record route rate-limited,
 * and the same effects on both routes.
 */

const m = vi.hoisted(() => ({
  limited: new Set<string>(),
  hits: [] as string[],
  authorizeAction: vi.fn(),
  signForUser: vi.fn(),
  afterBroadcast: vi.fn(),
}));

vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string, subject: string) => {
    m.hits.push(`${bucket}:${subject}`);
    return m.limited.has(bucket) ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true };
  },
}));
vi.mock("@/domain/session/session.data", () => ({ authorizeAction: m.authorizeAction }));
vi.mock("./signing.data", () => ({ signForUser: m.signForUser }));
vi.mock("./after-broadcast.data", () => ({ afterBroadcast: m.afterBroadcast }));

const { recordPosting, signPosting } = await import("./posting.actions");

const TX = "a".repeat(40);
const vote = { author: "bob", permlink: "post", weight: 5000 };

beforeEach(() => {
  vi.clearAllMocks();
  m.limited.clear();
  m.hits.length = 0;
  m.authorizeAction.mockResolvedValue({ ok: true, session: testServerSession("alice") });
  m.signForUser.mockResolvedValue({ ok: true, txId: TX });
  m.afterBroadcast.mockResolvedValue(undefined);
});

describe("signPosting (the server route)", () => {
  it("signs the validated input for the session's account, then applies the effects", async () => {
    expect(await signPosting("vote", vote)).toEqual({ success: true, data: { txId: TX } });
    expect(m.signForUser).toHaveBeenCalledWith(expect.objectContaining({ account: "alice" }), "vote", vote);
    expect(m.afterBroadcast).toHaveBeenCalledWith("alice", "vote", vote, TX);
  });

  it("refuses unknown actions and invalid input before the session is even read", async () => {
    expect(await signPosting("transfer", { to: "mallory" })).toEqual({ success: false, error: "invalid-input" });
    expect(await signPosting("vote", { ...vote, weight: 10_001 })).toEqual({ success: false, error: "invalid-input" });
    expect(await signPosting("follow", { following: "Bad Name!", follow: true })).toEqual({ success: false, error: "invalid-input" });
    expect(m.authorizeAction).not.toHaveBeenCalled();
    expect(m.signForUser).not.toHaveBeenCalled();
  });

  it("returns the signer's refusal and skips the effects", async () => {
    m.signForUser.mockResolvedValueOnce({ ok: false, error: "vote-changes-exhausted" });
    expect(await signPosting("vote", vote)).toEqual({ success: false, error: "vote-changes-exhausted" });
    expect(m.afterBroadcast).not.toHaveBeenCalled();
  });

  it("reports success when the broadcast happened but an effect failed", async () => {
    m.afterBroadcast.mockRejectedValueOnce(new Error("db down"));
    expect(await signPosting("vote", vote)).toEqual({ success: true, data: { txId: TX } });
  });

  it("refuses without a valid session or origin", async () => {
    m.authorizeAction.mockResolvedValueOnce({ ok: false, error: "forbidden-origin" });
    expect(await signPosting("vote", vote)).toEqual({ success: false, error: "forbidden-origin" });
    expect(m.signForUser).not.toHaveBeenCalled();
  });
});

describe("recordPosting (the wallet route)", () => {
  beforeEach(() => m.authorizeAction.mockResolvedValue({ ok: true, session: testSession("alice") }));

  it("applies the same effects for the session's account, rate-limited per action", async () => {
    expect(await recordPosting("follow", { following: "bob", follow: true }, TX)).toEqual({ success: true, data: undefined });
    expect(m.afterBroadcast).toHaveBeenCalledWith("alice", "follow", { following: "bob", follow: true }, TX);
    expect(m.hits).toEqual(["postingRecord:account:alice"]);
    await recordPosting("like", { intents: [{ author: "bob", permlink: "post", action: "like" }] }, null);
    expect(m.hits.at(-1)).toBe("likeRecord:account:alice");
  });

  it("refuses bad input, malformed transaction ids, missing sessions and callers over the limit", async () => {
    expect(await recordPosting("vote", vote, "not-a-tx")).toEqual({ success: false, error: "invalid-input" });
    expect(await recordPosting("comment", { mode: "create", body: "" }, TX)).toEqual({ success: false, error: "invalid-input" });
    m.authorizeAction.mockResolvedValueOnce({ ok: false, error: "not-logged-in" });
    expect(await recordPosting("vote", vote, TX)).toEqual({ success: false, error: "not-logged-in" });
    m.limited.add("postingRecord");
    expect(await recordPosting("vote", vote, TX)).toEqual({ success: false, error: "rate-limited" });
    expect(m.afterBroadcast).not.toHaveBeenCalled();
  });
});

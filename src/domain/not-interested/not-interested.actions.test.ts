import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/** "Not interested"'s Server Actions: input checked, origin and session first, the session's account, rate-limited. */

const m = vi.hoisted(() => ({ auth: null as unknown, allowed: true, set: vi.fn(), page: vi.fn() }));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: m.allowed }) }));
vi.mock("./not-interested.data", () => ({ setNotInterested: m.set }));
vi.mock("./not-interested-page.data", () => ({ getNotInterestedPage: m.page }));

const { loadMoreNotInterested, markNotInterested } = await import("./not-interested.actions");

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.allowed = true;
  m.set.mockReset();
  m.page.mockReset();
});

describe("markNotInterested", () => {
  it("marks and unmarks for the session's account", async () => {
    expect(await markNotInterested({ author: "alice", permlink: "p", notInterested: true })).toEqual({ success: true, data: undefined });
    expect(m.set).toHaveBeenCalledWith("me", { author: "alice", permlink: "p", notInterested: true }, true);
    await markNotInterested({ author: "alice", permlink: "p", notInterested: false });
    expect(m.set).toHaveBeenLastCalledWith("me", { author: "alice", permlink: "p", notInterested: false }, false);
  });

  it("refuses bad input, other origins or no session, and too many marks", async () => {
    expect(await markNotInterested({ author: "Bad Name", permlink: "p", notInterested: true })).toEqual({ success: false, error: "invalid-input" });
    m.auth = { ok: false, error: "forbidden-origin" };
    expect(await markNotInterested({ author: "alice", permlink: "p", notInterested: true })).toEqual({ success: false, error: "forbidden-origin" });
    m.auth = { ok: true, session: testSession("me") };
    m.allowed = false;
    expect(await markNotInterested({ author: "alice", permlink: "p", notInterested: true })).toEqual({ success: false, error: "rate-limited" });
    expect(m.set).not.toHaveBeenCalled();
  });

  it("answers failed when the database does, without throwing", async () => {
    m.set.mockRejectedValueOnce(new Error("down"));
    expect(await markNotInterested({ author: "alice", permlink: "p", notInterested: true })).toEqual({ success: false, error: "failed" });
  });
});

describe("loadMoreNotInterested", () => {
  it("reads the next page for the session; refuses a cursor that is too long", async () => {
    m.page.mockResolvedValueOnce({ status: "ok", page: { posts: [], nextCursor: null, asOf: "2027-01-02T00:00:00.000Z" } });
    expect(await loadMoreNotInterested("abc")).toEqual({ success: true, data: { posts: [], nextCursor: null, asOf: "2027-01-02T00:00:00.000Z" } });
    expect(await loadMoreNotInterested("x".repeat(600))).toEqual({ success: false, error: "invalid-input" });
  });
});

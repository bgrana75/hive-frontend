import { beforeEach, describe, expect, it, vi } from "vitest";

/** loadVoters: public (no session needed), origin-checked, rate-limited per account or IP; the first page carries the count and the viewer's own vote. */

const m = vi.hoisted(() => ({
  page: vi.fn(),
  summary: vi.fn(),
  mine: vi.fn(),
  hitRateLimit: vi.fn(async () => ({ allowed: true })),
  getSession: vi.fn(async (): Promise<{ account: string } | null> => null),
  isSameOrigin: vi.fn(async () => true),
}));
vi.mock("./vote.data", () => ({ getVotersPage: m.page, getVotersSummary: m.summary, getVoterOf: m.mine }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: m.hitRateLimit }));
vi.mock("@/domain/session/session.data", () => ({ getSession: m.getSession, authorizeAction: vi.fn() }));
vi.mock("@/server/request", () => ({ isSameOrigin: m.isSameOrigin, clientIp: async () => "203.0.113.9" }));
vi.mock("@/server/logger", async (original) => ({ ...(await original<typeof import("@/server/logger")>()), createLogger: () => ({ error: () => undefined, warn: () => undefined }) }));

const { loadVoters } = await import("./vote.actions");

const query = { author: "bob", permlink: "post", sort: "value" as const, cursor: null };
const mine = { voter: { name: "alice", avatarUrl: "a", profileUrl: "/@alice" }, weight: 5000, rshares: 1, votedAt: "2026-12-23T10:00:00.000Z" };

beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockClear();
  m.page.mockResolvedValue({ voters: [], next: "1~carol" });
  m.summary.mockResolvedValue({ total: 128, netRshares: 5e12 });
  m.mine.mockResolvedValue(mine);
  // getSession is React-cached per request: the rate limit and the action read the same value.
  m.getSession.mockResolvedValue(null);
});

describe("loadVoters", () => {
  it("logged out: the first page and the count, no own vote, limited per IP", async () => {
    const result = await loadVoters(query);
    expect(result).toMatchObject({ success: true, data: { voters: [], next: "1~carol", summary: { total: 128, netRshares: 5e12 }, mine: null } });
    expect(m.page).toHaveBeenCalledWith("bob", "post", "value", null);
    expect(m.mine).not.toHaveBeenCalled();
    expect(m.hitRateLimit).toHaveBeenCalledWith("voters", "ip:203.0.113.9");
  });

  it("logged in: the viewer's own vote (from the session, never the input), limited per account", async () => {
    m.getSession.mockResolvedValue({ account: "alice" });
    const result = await loadVoters(query);
    expect(m.mine).toHaveBeenCalledWith("bob", "post", "alice");
    expect(result).toMatchObject({ success: true, data: { mine } });
    expect(m.hitRateLimit).toHaveBeenCalledWith("voters", "account:alice");
  });

  it("later pages: only the page", async () => {
    m.getSession.mockResolvedValue({ account: "alice" });
    const result = await loadVoters({ ...query, sort: "newest", cursor: "2026-12-23T10:00:00.000Z~carol" });
    expect(m.page).toHaveBeenCalledWith("bob", "post", "newest", "2026-12-23T10:00:00.000Z~carol");
    expect(m.summary).not.toHaveBeenCalled();
    expect(m.mine).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: true, data: { summary: null, mine: null } });
  });

  it("refuses bad input, another origin and too many requests, and reports a failed read", async () => {
    expect(await loadVoters({ ...query, author: "Not Valid" })).toEqual({ success: false, error: "invalid-input" });
    m.isSameOrigin.mockResolvedValueOnce(false);
    expect(await loadVoters(query)).toEqual({ success: false, error: "forbidden-origin" });
    m.hitRateLimit.mockResolvedValueOnce({ allowed: false });
    expect(await loadVoters(query)).toEqual({ success: false, error: "rate-limited" });
    m.page.mockRejectedValueOnce(new Error("timeout"));
    expect(await loadVoters(query)).toEqual({ success: false, error: "unavailable" });
  });
});

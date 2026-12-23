import { beforeEach, describe, expect, it, vi } from "vitest";

/** loadLikers: public, origin-checked, rate-limited per account or IP (`likers`). */

const m = vi.hoisted(() => ({
  getLikers: vi.fn(),
  hitRequesterRateLimit: vi.fn(async () => ({ allowed: true })),
  isSameOrigin: vi.fn(async () => true),
}));
vi.mock("./likers.data", () => ({ getLikers: m.getLikers }));
vi.mock("@/domain/rate-limit/requester.data", () => ({ hitRequesterRateLimit: m.hitRequesterRateLimit }));
vi.mock("@/server/request", () => ({ isSameOrigin: m.isSameOrigin }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ error: () => undefined }) }));

const { loadLikers } = await import("./likers.actions");

beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockClear();
  m.getLikers.mockResolvedValue({ likers: [], next: "2026-12-23T10:00:00.000Z~carol" });
});

describe("loadLikers", () => {
  it("reads the page for the item and cursor, counted for whoever asks", async () => {
    const result = await loadLikers({ author: "bob", permlink: "p", cursor: "2026-12-23T11:00:00.000Z~dave" });
    expect(m.getLikers).toHaveBeenCalledWith("bob", "p", "2026-12-23T11:00:00.000Z~dave");
    expect(m.hitRequesterRateLimit).toHaveBeenCalledWith("likers");
    expect(result).toMatchObject({ success: true, data: { likers: [], next: "2026-12-23T10:00:00.000Z~carol" } });
  });

  it("refuses bad input, another origin and too many requests, and reports a failed read", async () => {
    expect(await loadLikers({ author: "Bad Name", permlink: "p" })).toEqual({ success: false, error: "invalid-input" });
    m.isSameOrigin.mockResolvedValueOnce(false);
    expect(await loadLikers({ author: "bob", permlink: "p" })).toEqual({ success: false, error: "forbidden-origin" });
    m.hitRequesterRateLimit.mockResolvedValueOnce({ allowed: false });
    expect(await loadLikers({ author: "bob", permlink: "p" })).toEqual({ success: false, error: "rate-limited" });
    m.getLikers.mockRejectedValueOnce(new Error("db down"));
    expect(await loadLikers({ author: "bob", permlink: "p" })).toEqual({ success: false, error: "unavailable" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getAuthorKe: vi.fn(),
  getUserList: vi.fn(),
  hitRateLimit: vi.fn(async () => ({ allowed: true })),
  getSession: vi.fn(async (): Promise<{ account: string } | null> => null),
  isSameOrigin: vi.fn(async () => true),
}));
vi.mock("./user.data", () => ({ getAuthorKe: m.getAuthorKe, getUserList: m.getUserList }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: m.hitRateLimit }));
vi.mock("@/domain/session/session.data", () => ({ getSession: m.getSession }));
vi.mock("@/server/request", () => ({ isSameOrigin: m.isSameOrigin, clientIp: async () => "203.0.113.9" }));
vi.mock("@/server/logger", async (original) => ({ ...(await original<typeof import("@/server/logger")>()), createLogger: () => ({ error: () => undefined }) }));

import { loadAuthorKe } from "./user.actions";

beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockClear();
  m.getAuthorKe.mockResolvedValue({ ke: 1.34 });
});

describe("loadAuthorKe", () => {
  it("returns the account's KE from the one cached read", async () => {
    expect(await loadAuthorKe("storicious")).toEqual({ success: true, data: { ke: 1.34 } });
    expect(m.getAuthorKe).toHaveBeenCalledWith("storicious");
  });

  it("refuses a malformed name or another origin without reading", async () => {
    expect(await loadAuthorKe("Not An Account")).toEqual({ success: false, error: "invalid-input" });
    m.isSameOrigin.mockResolvedValueOnce(false);
    expect(await loadAuthorKe("storicious")).toEqual({ success: false, error: "forbidden-origin" });
    expect(m.getAuthorKe).not.toHaveBeenCalled();
  });

  it("is limited per IP before login, per account after, and stops when the limit is reached", async () => {
    await loadAuthorKe("storicious");
    expect(m.hitRateLimit).toHaveBeenLastCalledWith("authorKe", "ip:203.0.113.9");
    m.getSession.mockResolvedValueOnce({ account: "alice" });
    await loadAuthorKe("storicious");
    expect(m.hitRateLimit).toHaveBeenLastCalledWith("authorKe", "account:alice");
    m.hitRateLimit.mockResolvedValueOnce({ allowed: false });
    m.getAuthorKe.mockClear();
    expect(await loadAuthorKe("storicious")).toEqual({ success: false, error: "rate-limited" });
    expect(m.getAuthorKe).not.toHaveBeenCalled();
  });

  it("answers not-found for an unknown account and unavailable when no node answers", async () => {
    m.getAuthorKe.mockResolvedValueOnce(null);
    expect(await loadAuthorKe("nobody")).toEqual({ success: false, error: "not-found" });
    m.getAuthorKe.mockRejectedValueOnce(new Error("timeout"));
    expect(await loadAuthorKe("storicious")).toEqual({ success: false, error: "unavailable" });
  });
});

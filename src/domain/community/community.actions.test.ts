import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getCommunityDirectory: vi.fn(),
  hitRateLimit: vi.fn(async () => ({ allowed: true })),
  getSession: vi.fn(async (): Promise<{ account: string } | null> => null),
  isSameOrigin: vi.fn(async () => true),
}));
vi.mock("./community.data", () => ({ getCommunityDirectory: m.getCommunityDirectory }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: m.hitRateLimit }));
vi.mock("@/domain/session/session.data", () => ({ getSession: m.getSession }));
vi.mock("@/server/request", () => ({ isSameOrigin: m.isSameOrigin, clientIp: async () => "203.0.113.9" }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ error: () => undefined }) }));

import { COMMUNITY_PICKER_LIMIT } from "./community";
import { findCommunities } from "./community.actions";

/** The picker's search is the directory's one read (same filter, order, NSFW rule), first 8, as list entries. */

const detail = { name: "hive-1", title: "Photo", url: "/c/hive-1", avatarUrl: "a", subscribers: 5, about: "x", activeAuthors: 2 };

beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockClear();
  m.getCommunityDirectory.mockResolvedValue({ communities: [detail], page: 1, hasNext: false });
});

describe("findCommunities", () => {
  it("reads the directory's first page at the picker's size, with the directory's query rule", async () => {
    const result = await findCommunities("  photo%  ");
    expect(m.getCommunityDirectory).toHaveBeenCalledWith("photo", 1, COMMUNITY_PICKER_LIMIT);
    expect(result).toEqual({ success: true, data: [{ name: "hive-1", title: "Photo", url: "/c/hive-1", avatarUrl: "a", subscribers: 5 }] });
  });

  it("is limited per IP before login, per account after", async () => {
    await findCommunities("a");
    expect(m.hitRateLimit).toHaveBeenLastCalledWith("communitySearch", "ip:203.0.113.9");
    m.getSession.mockResolvedValueOnce({ account: "alice" });
    await findCommunities("a");
    expect(m.hitRateLimit).toHaveBeenLastCalledWith("communitySearch", "account:alice");
  });

  it("refuses other origins, the rate limit and oversized input without reading", async () => {
    m.isSameOrigin.mockResolvedValueOnce(false);
    expect(await findCommunities("a")).toEqual({ success: false, error: "forbidden-origin" });
    m.hitRateLimit.mockResolvedValueOnce({ allowed: false });
    expect(await findCommunities("a")).toEqual({ success: false, error: "rate-limited" });
    expect(await findCommunities("x".repeat(500))).toEqual({ success: false, error: "invalid-input" });
    expect(m.getCommunityDirectory).not.toHaveBeenCalled();
  });
});

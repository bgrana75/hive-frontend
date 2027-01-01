import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/** The "New posts" read: public lists from the shared cached first page, per-user lists behind origin, session and a rate limit. */

const page = (ids: number[]) => ({ posts: ids.map((id) => ({ id, createdAt: `2026-12-26T10:0${id}:00.000Z` })), nextCursor: null, asOf: "2026-12-26T10:10:00.000Z" });

const m = vi.hoisted(() => ({
  auth: null as unknown,
  allowed: true,
  hits: [] as string[],
  postFeed: vi.fn(),
  following: vi.fn(),
  forYou: vi.fn(),
  snaps: vi.fn(),
  newUsers: vi.fn(),
}));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string, subject: string) => {
    m.hits.push(`${bucket}:${subject}`);
    return { allowed: m.allowed };
  },
}));
vi.mock("@/domain/post/post.data", () => ({ getPostFeed: m.postFeed }));
vi.mock("@/domain/snap/snap.data", () => ({ getSnapTimeline: m.snaps }));
vi.mock("./following.data", () => ({ getFollowingFeed: m.following }));
vi.mock("./for-you.data", () => ({ getForYouFeed: m.forYou }));
vi.mock("./new-users.data", () => ({ getNewUsersFeed: m.newUsers }));
vi.mock("@/server/logger", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/logger")>()), createLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));

const { readFreshList } = await import("./fresh.data");

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.allowed = true;
  m.hits = [];
  for (const reader of [m.postFeed, m.following, m.forYou, m.snaps, m.newUsers]) reader.mockReset();
  m.postFeed.mockResolvedValue(page([3, 2]));
  m.following.mockResolvedValue({ status: "ok", page: page([5]), followingCount: 3 });
  m.forYou.mockResolvedValue({ status: "ok", mode: "personal", page: page([7]) });
});

describe("readFreshList", () => {
  it("a public list reads the cached first page, with no session or rate limit; keys only unless the page is asked", async () => {
    m.auth = { ok: false, error: "forbidden-origin" };
    const result = await readFreshList({ kind: "posts", sort: "new", scope: { kind: "all" } }, false);
    expect(result).toEqual({ status: "ok", items: [{ key: "3", at: "2026-12-26T10:03:00.000Z" }, { key: "2", at: "2026-12-26T10:02:00.000Z" }] });
    expect(m.postFeed).toHaveBeenCalledWith("new", null, { kind: "all" });
    expect(m.hits).toEqual([]);
    const withPage = await readFreshList({ kind: "posts", sort: "new", scope: { kind: "all" } }, true);
    expect(withPage.status === "ok" && withPage.page).toEqual(page([3, 2]));
  });

  it("Following and For you check the origin and session first, then the account's rate limit", async () => {
    expect(await readFreshList({ kind: "following" }, false)).toEqual({ status: "ok", items: [{ key: "5", at: "2026-12-26T10:05:00.000Z" }] });
    expect(m.hits).toEqual(["listFresh:me"]);
    expect((await readFreshList({ kind: "for-you" }, true)).status).toBe("ok");
    expect(m.hits).toEqual(["listFresh:me", "listFresh:me"]);
  });

  it("refuses another origin, no session, and too many checks, before reading anything", async () => {
    m.auth = { ok: false, error: "forbidden-origin" };
    expect(await readFreshList({ kind: "following" }, false)).toEqual({ status: "forbidden-origin" });
    m.auth = { ok: false, error: "not-logged-in" };
    expect(await readFreshList({ kind: "for-you" }, false)).toEqual({ status: "not-logged-in" });
    m.auth = { ok: true, session: testSession("me") };
    m.allowed = false;
    expect(await readFreshList({ kind: "following" }, true)).toEqual({ status: "rate-limited" });
    expect(m.following).not.toHaveBeenCalled();
    expect(m.forYou).not.toHaveBeenCalled();
  });

  it("a failing reader is 'unavailable', never a thrown error", async () => {
    m.postFeed.mockRejectedValue(new Error("db down"));
    expect(await readFreshList({ kind: "posts", sort: "hot", scope: { kind: "all" } }, false)).toEqual({ status: "unavailable" });
  });

  it("snaps read the variant and filter the reader sees", async () => {
    m.snaps.mockResolvedValue({ snaps: [{ author: { name: "alice" }, permlink: "s", createdAt: "x" }], nextCursor: null, asOf: "y" });
    expect(await readFreshList({ kind: "snaps", community: "hive-123", hideAutomated: false }, false)).toEqual({ status: "ok", items: [{ key: "alice/s", at: "x" }] });
    expect(m.snaps).toHaveBeenCalledWith(null, { container: null, community: "hive-123" }, false);
  });
});

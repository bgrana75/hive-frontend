import { beforeEach, describe, expect, it, vi } from "vitest";

import { encodeArchiveCursor } from "@/domain/content/content";

/** "Load more" on a posts feed: pages past the mirror count against the requester's limit; others do not. */

const m = vi.hoisted(() => ({ limit: vi.fn(), feed: vi.fn(), author: vi.fn() }));

vi.mock("@/domain/rate-limit/requester.data", () => ({ hitRequesterRateLimit: m.limit }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => null }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ info: vi.fn(), error: vi.fn() }) }));
vi.mock("./post.data", () => ({ getPostFeed: m.feed, getAuthorPosts: m.author, getAuthorBlog: vi.fn() }));

const { loadMorePosts } = await import("./post.actions");

const page = { posts: [], nextCursor: null, asOf: "2026-12-27T12:00:00.000Z" };
const community = { kind: "community", name: "hive-173115" } as const;
const chainCursor = encodeArchiveCursor({ phase: "chain", beforeId: null, createdBefore: "2026-12-15T11:00:27.000Z", last: { author: "toffer", permlink: "pull-out-your-3-ep31" } });
const mirrorCursor = encodeArchiveCursor({ phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 });

beforeEach(() => {
  m.limit.mockReset().mockResolvedValue({ allowed: true });
  m.feed.mockReset().mockResolvedValue(page);
  m.author.mockReset().mockResolvedValue(page);
});

describe("loadMorePosts past the mirror", () => {
  it("a chain page counts against the requester's feedArchive limit", async () => {
    expect(await loadMorePosts("new", chainCursor, community)).toEqual({ success: true, data: page });
    expect(m.limit).toHaveBeenCalledWith("feedArchive");
    expect(m.feed).toHaveBeenCalledWith("new", chainCursor, community);
  });

  it("over the limit: refused before any read", async () => {
    m.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect(await loadMorePosts("new", chainCursor, community)).toEqual({ success: false, error: "rate-limited" });
    expect(m.feed).not.toHaveBeenCalled();
  });

  it("a mirror page is not counted", async () => {
    await loadMorePosts("new", mirrorCursor, community);
    expect(m.limit).not.toHaveBeenCalled();
  });
});

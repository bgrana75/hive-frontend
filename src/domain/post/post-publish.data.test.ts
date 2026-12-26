import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  chainContentByKey: vi.fn(),
  mirrorChainRecord: vi.fn(async () => undefined),
  invalidatePost: vi.fn(),
  indexOwnReblog: vi.fn(async () => true),
}));
vi.mock("@/domain/reblog/reblog.data", () => ({ indexOwnReblog: mocks.indexOwnReblog }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ error: () => undefined, info: () => undefined, warn: () => undefined }) }));
vi.mock("@/domain/content/content.data", () => ({ chainContentByKey: mocks.chainContentByKey, mirrorChainRecord: mocks.mirrorChainRecord }));
vi.mock("./post.data", () => ({ invalidatePost: mocks.invalidatePost }));

import { postDigest } from "./post-publish";
import { syncPublishedPost } from "./post-publish.data";

/** "Is my post on chain yet?": only the chain's own data counts, and only once it matches what was sent. */

const record = { title: "My trip", body: "Day one", community: null as string | null };
const chain = (extra: Record<string, unknown> = {}) => ({ parentAuthor: "", deleted: false, editedAt: null, record, source: "primary", ...extra });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
});

describe("syncPublishedPost", () => {
  it("is not published while HafSQL has no post, or an older text of it", async () => {
    const digest = await postDigest("My trip", "Day one");
    mocks.chainContentByKey.mockResolvedValueOnce(null);
    expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(false);
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ record: { title: "My trip", body: "Old text" } }));
    expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(false);
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ parentAuthor: "bob" }));
    expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(false);
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ deleted: true }));
    expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(false);
    expect(mocks.mirrorChainRecord).not.toHaveBeenCalled();
    expect(mocks.invalidatePost).not.toHaveBeenCalled();
  });

  it("once HafSQL has the text as sent: mirrors the chain's record and expires the post's page", async () => {
    mocks.chainContentByKey.mockResolvedValueOnce(chain());
    expect(await syncPublishedPost("alice", "my-trip", await postDigest("My trip", "Day one"))).toBe(true);
    expect(mocks.chainContentByKey).toHaveBeenCalledWith("alice", "my-trip");
    expect(mocks.mirrorChainRecord).toHaveBeenCalledWith(record);
    // Its page now; the feeds may show the old pages once more while they refresh.
    expect(mocks.invalidatePost).toHaveBeenCalledWith("alice", "my-trip", "soon");
  });

  it("read from the Hive API (HafSQL lags or is down): published and the page expired, but nothing is mirrored", async () => {
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ source: "fallback" }));
    expect(await syncPublishedPost("alice", "my-trip", await postDigest("My trip", "Day one"))).toBe(true);
    expect(mocks.mirrorChainRecord).not.toHaveBeenCalled();
    expect(mocks.invalidatePost).toHaveBeenCalledWith("alice", "my-trip", "soon");
  });

  it("a new community post: also indexes the author's own reblog (the Blog view), never for a blog post, an edit or a Hive API read", async () => {
    const digest = await postDigest("My trip", "Day one");
    const inCommunity = { ...record, community: "hive-193552" };
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ record: inCommunity }));
    expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(true);
    expect(mocks.indexOwnReblog).toHaveBeenCalledWith("alice", "my-trip");
    mocks.indexOwnReblog.mockClear();
    mocks.chainContentByKey.mockResolvedValueOnce(chain());
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ record: inCommunity, editedAt: new Date() }));
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ record: inCommunity, source: "fallback" }));
    for (let i = 0; i < 3; i++) expect(await syncPublishedPost("alice", "my-trip", digest)).toBe(true);
    expect(mocks.indexOwnReblog).not.toHaveBeenCalled();
  });

  it("a failed own-reblog read does not fail the publish check (the light pass indexes it)", async () => {
    mocks.indexOwnReblog.mockRejectedValueOnce(new Error("hafsql down"));
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ record: { ...record, community: "hive-193552" } }));
    expect(await syncPublishedPost("alice", "my-trip", await postDigest("My trip", "Day one"))).toBe(true);
    expect(mocks.invalidatePost).toHaveBeenCalledWith("alice", "my-trip", "soon");
  });
});

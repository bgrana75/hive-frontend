import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  chainContentByKey: vi.fn(),
  mirrorChainRecord: vi.fn(async () => undefined),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: mocks.updateTag, revalidateTag: mocks.revalidateTag }));
vi.mock("@/domain/content/content.data", () => ({ chainContentByKey: mocks.chainContentByKey, mirrorChainRecord: mocks.mirrorChainRecord }));
vi.mock("./post.data", () => ({ POSTS_CACHE_TAG: "posts", postCacheTag: (author: string, permlink: string) => `post:${author}/${permlink}` }));

import { postDigest } from "./post-publish";
import { syncPublishedPost } from "./post-publish.data";

/** "Is my post on chain yet?": only the chain's own data counts, and only once it matches what was sent. */

const record = { title: "My trip", body: "Day one" };
const chain = (extra: Record<string, unknown> = {}) => ({ parentAuthor: "", deleted: false, record, source: "primary", ...extra });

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
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("once HafSQL has the text as sent: mirrors the chain's record and expires the post's page", async () => {
    mocks.chainContentByKey.mockResolvedValueOnce(chain());
    expect(await syncPublishedPost("alice", "my-trip", await postDigest("My trip", "Day one"))).toBe(true);
    expect(mocks.chainContentByKey).toHaveBeenCalledWith("alice", "my-trip");
    expect(mocks.mirrorChainRecord).toHaveBeenCalledWith(record);
    expect(mocks.updateTag).toHaveBeenCalledWith("post:alice/my-trip");
    expect(mocks.revalidateTag).toHaveBeenCalledWith("posts", "max");
  });

  it("read from the Hive API (HafSQL lags or is down): published and the page expired, but nothing is mirrored", async () => {
    mocks.chainContentByKey.mockResolvedValueOnce(chain({ source: "fallback" }));
    expect(await syncPublishedPost("alice", "my-trip", await postDigest("My trip", "Day one"))).toBe(true);
    expect(mocks.mirrorChainRecord).not.toHaveBeenCalled();
    expect(mocks.updateTag).toHaveBeenCalledWith("post:alice/my-trip");
  });
});

import { describe, expect, it } from "vitest";

import { isPendingPostFresh, PENDING_POST_MAX_AGE_MS, postDigest } from "./post-publish";

describe("postDigest", () => {
  it("is the SHA-256 of the trimmed title and the body, the same wherever it is computed", async () => {
    const digest = await postDigest("  My trip ", "Body");
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await postDigest("My trip", "Body")).toBe(digest);
    expect(await postDigest("My trip", "Body edited")).not.toBe(digest);
    expect(await postDigest("My trip!", "Body")).not.toBe(digest);
  });
});

describe("pending posts", () => {
  it("are forgotten after a while", () => {
    expect(isPendingPostFresh({ sentAt: 1_000 }, 1_000 + PENDING_POST_MAX_AGE_MS)).toBe(true);
    expect(isPendingPostFresh({ sentAt: 1_000 }, 1_001 + PENDING_POST_MAX_AGE_MS)).toBe(false);
  });
});

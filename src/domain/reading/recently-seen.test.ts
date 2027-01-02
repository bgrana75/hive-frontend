import { describe, expect, it } from "vitest";

import { decodeRecentlySeenCursor, encodeRecentlySeenCursor, RECENTLY_SEEN, RECENTLY_SEEN_CURSOR_MAX_LENGTH, recentlySeenSince } from "./recently-seen";

describe("the Recently seen cursor", () => {
  it("round-trips the list's clock and the last post, within its length", () => {
    const cursor = { asOf: "2027-01-01T12:00:00.000Z", shownAt: "2027-01-01T11:59:58.123Z", author: "a".repeat(16), permlink: "p".repeat(256) };
    const encoded = encodeRecentlySeenCursor(cursor);
    expect(encoded.length).toBeLessThanOrEqual(RECENTLY_SEEN_CURSOR_MAX_LENGTH);
    expect(decodeRecentlySeenCursor(encoded)).toEqual(cursor);
  });

  it("is null (the first page) for anything malformed", () => {
    expect(decodeRecentlySeenCursor("nope")).toBeNull();
    expect(decodeRecentlySeenCursor(null)).toBeNull();
    expect(decodeRecentlySeenCursor("x".repeat(RECENTLY_SEEN_CURSOR_MAX_LENGTH + 1))).toBeNull();
  });

  it("looks back RECENTLY_SEEN.days from the list's clock", () => {
    const asOf = new Date("2027-01-08T00:00:00Z");
    expect(recentlySeenSince(asOf).toISOString()).toBe(new Date(asOf.getTime() - RECENTLY_SEEN.days * 86_400_000).toISOString());
  });
});

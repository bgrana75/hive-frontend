import { describe, expect, it } from "vitest";

import { decodeMarkedCursor, encodeMarkedCursor, MARKED_CURSOR_MAX_LENGTH, markedStatesOf } from "./marked-posts";

/** Marked lists (Saved, Not interested): one cursor and one answer shape for the viewer batch. */

describe("marked lists", () => {
  it("round-trips the cursor and refuses anything else", () => {
    const cursor = { at: "2027-01-02T10:00:00.000Z", author: "alice", permlink: "a-post" };
    expect(decodeMarkedCursor(encodeMarkedCursor(cursor))).toEqual(cursor);
    expect(decodeMarkedCursor("not-a-cursor")).toBeNull();
    expect(decodeMarkedCursor("x".repeat(MARKED_CURSOR_MAX_LENGTH + 1))).toBeNull();
    expect(decodeMarkedCursor(null)).toBeNull();
  });

  it("answers every target asked, true only for the marked ones", () => {
    const targets = [
      { author: "alice", permlink: "a" },
      { author: "bob", permlink: "b" },
    ];
    expect(markedStatesOf(targets, [{ author: "bob", permlink: "b" }])).toEqual({ "alice/a": false, "bob/b": true });
  });
});

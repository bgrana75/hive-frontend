import { describe, expect, it } from "vitest";

import { READING } from "@/domain/interest-profile/interest-profile";

import { changesProfile, compactReport, MAX_READING_EVENTS, readingReportSchema } from "./reading";

const target = { author: "alice", permlink: "a-post" };

describe("readingReportSchema", () => {
  it("accepts the three kinds with valid keys, dwell with a positive capped time", () => {
    expect(readingReportSchema.safeParse({ events: [{ kind: "impression", ...target }, { kind: "open", ...target }, { kind: "dwell", ...target, ms: 1000 }] }).success).toBe(true);
  });

  it("refuses unknown kinds, bad keys, empty or oversized batches and dwell past the cap", () => {
    const refused = [
      { events: [] },
      { events: [{ kind: "vote", ...target }] },
      { events: [{ kind: "open", author: "Not An Account", permlink: "x" }] },
      { events: [{ kind: "dwell", ...target, ms: READING.maxDwellMs + 1 }] },
      { events: [{ kind: "dwell", ...target, ms: 0 }] },
      { events: Array.from({ length: MAX_READING_EVENTS + 1 }, () => ({ kind: "open", ...target })) },
      null,
    ];
    for (const body of refused) expect(readingReportSchema.safeParse(body).success).toBe(false);
  });
});

describe("compactReport", () => {
  it("keeps one impression and one open per post and sums dwell up to the cap", () => {
    const events = compactReport([
      { kind: "impression", ...target },
      { kind: "impression", ...target },
      { kind: "open", ...target },
      { kind: "dwell", ...target, ms: 400_000 },
      { kind: "dwell", ...target, ms: 400_000 },
      { kind: "impression", author: "bob", permlink: "b" },
    ]);
    expect(events).toEqual([
      { kind: "impression", ...target },
      { kind: "open", ...target },
      { kind: "dwell", ...target, ms: READING.maxDwellMs },
      { kind: "impression", author: "bob", permlink: "b" },
    ]);
  });

  it("says a report changes the profile only when it has more than impressions", () => {
    expect(changesProfile([{ kind: "impression", ...target }])).toBe(false);
    expect(changesProfile([{ kind: "impression", ...target }, { kind: "open", ...target }])).toBe(true);
  });
});

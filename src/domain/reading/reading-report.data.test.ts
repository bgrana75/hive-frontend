import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/**
 * Storing reading reports: same origin and a session first, a rate limit per account, nothing
 * stored when personalisation is off, reports compacted, the profile marked dirty only when the
 * report says more than impressions. Clearing deletes every event and the profile.
 */

const m = vi.hoisted(() => ({
  sameOrigin: true,
  session: null as unknown,
  allowed: true,
  preference: null as { personalise: boolean } | null,
  created: [] as unknown[],
  deleted: [] as unknown[],
  dirty: vi.fn(),
  profileDeleted: vi.fn(),
  notInterestedDeleted: vi.fn(),
  limited: [] as string[],
}));

vi.mock("@/server/request", () => ({ isSameOrigin: async () => m.sameOrigin, SECURE_COOKIES: false }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string, subject: string) => {
    m.limited.push(`${bucket}:${subject}`);
    return { allowed: m.allowed };
  },
}));
vi.mock("@/domain/interest-profile/interest-profile.data", () => ({ markProfileDirty: m.dirty, deleteInterestProfile: m.profileDeleted }));
vi.mock("@/domain/not-interested/not-interested.data", () => ({ deleteNotInterested: m.notInterestedDeleted }));
vi.mock("@/server/db", () => ({
  getDb: () => ({
    readingPreference: { findUnique: async () => m.preference, upsert: vi.fn() },
    readingEvent: {
      createMany: async ({ data }: { data: unknown[] }) => {
        m.created.push(...data);
        return { count: data.length };
      },
      deleteMany: async ({ where }: { where: unknown }) => {
        m.deleted.push(where);
        return { count: 7 };
      },
    },
  }),
}));

const { clearReadingHistory, pruneReadingEvents } = await import("./reading.data");
const { recordReadingReport } = await import("./reading-report.data");

const target = { author: "alice", permlink: "p" };

beforeEach(() => {
  m.sameOrigin = true;
  m.session = testSession("me");
  m.allowed = true;
  m.preference = null;
  m.created = [];
  m.deleted = [];
  m.limited = [];
  m.dirty.mockReset();
  m.profileDeleted.mockReset();
});

describe("recordReadingReport", () => {
  it("refuses other origins and anonymous readers, storing nothing", async () => {
    m.sameOrigin = false;
    expect(await recordReadingReport({ events: [{ kind: "open", ...target }] })).toEqual({ status: "forbidden" });
    m.sameOrigin = true;
    m.session = null;
    expect(await recordReadingReport({ events: [{ kind: "open", ...target }] })).toEqual({ status: "not-logged-in" });
    expect(m.created).toEqual([]);
  });

  it("is rate-limited per account", async () => {
    m.allowed = false;
    expect(await recordReadingReport({ events: [{ kind: "open", ...target }] })).toEqual({ status: "rate-limited" });
    expect(m.limited).toEqual(["readingReport:account:me"]);
  });

  it("stores nothing when the account turned personalisation off", async () => {
    m.preference = { personalise: false };
    expect(await recordReadingReport({ events: [{ kind: "open", ...target }] })).toEqual({ status: "off" });
    expect(m.created).toEqual([]);
  });

  it("stores the compacted events for the session's account and marks the profile when it matters", async () => {
    const result = await recordReadingReport({
      events: [
        { kind: "impression", ...target },
        { kind: "impression", ...target },
        { kind: "dwell", ...target, ms: 2_000 },
      ],
    });
    expect(result).toEqual({ status: "stored", count: 2 });
    expect(m.created).toEqual([
      { account: "me", kind: "impression", ...target, value: null, source: "other" },
      { account: "me", kind: "dwell", ...target, value: 2_000, source: null },
    ]);
    expect(m.dirty).toHaveBeenCalledWith("me");
  });

  it("does not mark the profile for impressions alone", async () => {
    await recordReadingReport({ events: [{ kind: "impression", ...target }] });
    expect(m.dirty).not.toHaveBeenCalled();
  });
});

describe("clearing and pruning", () => {
  it("clears every event of the account, its Not interested marks and its profile", async () => {
    expect(await clearReadingHistory("me")).toBe(7);
    expect(m.deleted).toEqual([{ account: "me" }]);
    expect(m.notInterestedDeleted).toHaveBeenCalledWith("me");
    expect(m.profileDeleted).toHaveBeenCalledWith("me");
  });

  it("prunes raw events older than 90 days", async () => {
    await pruneReadingEvents(new Date("2026-12-22T00:00:00Z"));
    expect(m.deleted).toEqual([{ createdAt: { lt: new Date("2026-09-23T00:00:00Z") } }]);
  });
});

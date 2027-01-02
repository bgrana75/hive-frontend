import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings → Privacy: "Clear my reading history" deletes the events, the "Not interested" marks and the whole profile row (its
 * terms and faded authors with it); turning personalisation off deletes nothing but stops use.
 */

const m = vi.hoisted(() => ({ calls: [] as [string, unknown][] }));

vi.mock("@/server/db", () => ({
  getDb: () => ({
    readingEvent: {
      deleteMany: async (args: unknown) => {
        m.calls.push(["readingEvent.deleteMany", args]);
        return { count: 7 };
      },
    },
    notInterested: {
      deleteMany: async (args: unknown) => {
        m.calls.push(["notInterested.deleteMany", args]);
        return { count: 2 };
      },
    },
    interestProfile: {
      deleteMany: async (args: unknown) => {
        m.calls.push(["interestProfile.deleteMany", args]);
        return { count: 1 };
      },
      upsert: async (args: unknown) => {
        m.calls.push(["interestProfile.upsert", args]);
        return {};
      },
    },
    readingPreference: {
      upsert: async (args: unknown) => {
        m.calls.push(["readingPreference.upsert", args]);
        return {};
      },
    },
  }),
}));

const { clearReadingHistory, setPersonalise } = await import("./reading.data");

beforeEach(() => {
  m.calls = [];
});

describe("clearing and switching off", () => {
  it("clear deletes the account's events, its Not interested marks and its whole profile row: terms and faded authors included", async () => {
    await clearReadingHistory("alice");
    expect(m.calls).toEqual([
      ["readingEvent.deleteMany", { where: { account: "alice" } }],
      ["notInterested.deleteMany", { where: { account: "alice" } }],
      ["interestProfile.deleteMany", { where: { account: "alice" } }],
    ]);
  });

  it("off only records the choice (nothing deleted, nothing marked for a rebuild)", async () => {
    await setPersonalise("alice", false);
    expect(m.calls.map(([name]) => name)).toEqual(["readingPreference.upsert"]);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The `profiles` stream: marks profiles with likes newer than the likes cursor it last saw, then
 * rebuilds due profiles (at most PROFILE_REBUILDS_PER_PASS), each from its evidence, with
 * `computed_at` = the pass time.
 */

const m = vi.hoisted(() => ({
  state: { profiles: null as string | null, likes: "500" as string | null },
  commits: [] as unknown[][],
  executed: [] as string[],
  due: [] as { account: string }[],
  upserts: [] as unknown[],
  finished: vi.fn(),
  upsertFails: false,
  queries: [] as string[],
}));

vi.mock("@/domain/ingest/ingest.data", () => ({
  readStreamState: async (stream: "profiles" | "likes") => ({ cursor: m.state[stream], completedAt: null }),
  commitPage: async (stream: string, expected: unknown, next: unknown, write: (tx: unknown) => Promise<number>) => {
    m.commits.push([stream, expected, next]);
    return write({
      $executeRaw: async (strings: TemplateStringsArray) => {
        m.executed.push(strings.join("?"));
        return 2;
      },
    });
  },
  finishRun: m.finished,
}));
vi.mock("@/server/db", () => ({
  getDb: () => ({
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      m.queries.push(sql);
      if (sql.includes("FROM interest_profile p")) return m.due;
      return [];
    },
    interestProfile: {
      upsert: async (args: unknown) => {
        if (m.upsertFails) throw new Error('relation "interest_profile" does not exist');
        m.upserts.push(args);
        return args;
      },
    },
  }),
}));

const { markProfileDirty, rebuildInterestProfiles, PROFILE_REBUILDS_PER_PASS } = await import("./interest-profile.data");

beforeEach(() => {
  m.state = { profiles: null, likes: "500" };
  m.commits = [];
  m.executed = [];
  m.due = [];
  m.upserts = [];
  m.finished.mockReset();
  m.upsertFails = false;
});

describe("markProfileDirty", () => {
  it("never fails its caller (a save, a posting effect), even when the table is missing", async () => {
    m.upsertFails = true;
    await expect(markProfileDirty("alice")).resolves.toBeUndefined();
  });
});

describe("rebuildInterestProfiles", () => {
  it("on its first run only takes the likes cursor, then rebuilds what is due", async () => {
    m.due = [{ account: "alice" }];
    const now = new Date("2026-12-22T12:00:00Z");
    const result = await rebuildInterestProfiles(now);
    expect(m.commits).toEqual([["profiles", null, "500"]]);
    expect(m.executed).toEqual([]);
    expect(m.upserts).toEqual([
      expect.objectContaining({ where: { account: "alice" }, update: expect.objectContaining({ computedAt: now, signals: 0 }) }),
    ]);
    expect(result).toMatchObject({ stream: "profiles", written: 1 });
    expect(PROFILE_REBUILDS_PER_PASS).toBe(50);
  });

  it("marks profiles with likes after the cursor it last saw", async () => {
    m.state = { profiles: "400", likes: "500" };
    const result = await rebuildInterestProfiles();
    expect(m.commits).toEqual([["profiles", "400", "500"]]);
    expect(m.executed[0]).toContain("UPDATE interest_profile");
    expect(result.details).toEqual({ likedDirty: 2, rebuildFailed: 0 });
  });

  it("keeps rebuilding the others when one profile fails, and counts it", async () => {
    m.state = { profiles: "500", likes: "500" };
    m.due = [{ account: "alice" }, { account: "bob" }];
    m.upsertFails = true;
    const result = await rebuildInterestProfiles();
    expect(result).toMatchObject({ written: 0, details: { likedDirty: 0, rebuildFailed: 2 } });
  });

  it("does nothing to the cursor when no like arrived", async () => {
    m.state = { profiles: "500", likes: "500" };
    await rebuildInterestProfiles();
    expect(m.commits).toEqual([]);
  });

  it("never rebuilds (so never refills terms or faded authors) for an account with personalisation off", async () => {
    await rebuildInterestProfiles(new Date("2026-12-25T12:00:00Z"));
    const due = m.queries.find((sql) => sql.includes("FROM interest_profile p"));
    expect(due).toContain("r.personalise IS NOT FALSE");
  });

  it("stores the terms and faded authors with the rest of the row", async () => {
    m.due = [{ account: "alice" }];
    await rebuildInterestProfiles(new Date("2026-12-25T12:00:00Z"));
    expect(m.upserts[0]).toEqual(expect.objectContaining({ update: expect.objectContaining({ terms: {}, fatigue: {} }) }));
  });
});

describe("seeding evidence", () => {
  it("reads the account's own root posts and the posts it replied to (not its own threads), newest first and bounded", async () => {
    const { rebuildInterestProfile } = await import("./interest-profile.data");
    await rebuildInterestProfile("alice", new Date("2027-01-02T00:00:00Z"));
    const seed = m.queries.find((sql) => sql.includes("'ownPost'")) ?? "";
    expect(seed).toContain("WHERE c.author = ? AND c.kind = 'POST'");
    expect(seed).toContain("FROM reply r JOIN content c ON c.author = r.root_author");
    expect(seed).toContain("r.author = ? AND r.root_author <> ? AND r.root_author <> ALL(?::text[])");
    expect(seed.match(/LIMIT \?/g)).toHaveLength(2);
  });
});

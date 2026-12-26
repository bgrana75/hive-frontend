import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORK } from "./network";

/** The `network` stream: bounded HafSQL reads per reader, exclusions, failure keeps what was stored. */

const m = vi.hoisted(() => ({
  hafsql: [] as { sql: string; params: readonly unknown[]; options: unknown }[],
  answer: (() => []) as (sql: string, params: readonly unknown[]) => unknown[],
  raw: [] as { sql: string; values: unknown[] }[],
  rawAnswer: [] as unknown[][],
  updates: [] as unknown[],
  finished: vi.fn(),
}));

vi.mock("@/domain/ingest/ingest.data", () => ({
  meteredHafsql: () => async (sql: string, params: readonly unknown[] = [], options?: unknown) => {
    m.hafsql.push({ sql, params, options });
    return m.answer(sql, params);
  },
  finishRun: m.finished,
}));

vi.mock("@/server/db", () => ({
  getDb: () => ({
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      m.raw.push({ sql: strings.join("?"), values });
      return m.rawAnswer.shift() ?? [];
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      m.raw.push({ sql: strings.join("?"), values });
      return 0;
    },
    interestProfile: {
      updateMany: async (args: unknown) => {
        m.updates.push(args);
        return { count: 1 };
      },
    },
  }),
}));

const { readNetwork, refreshNetworks } = await import("./network.data");

const query = (await import("@/domain/ingest/ingest.data")).meteredHafsql({ queries: 0, totalMs: 0, maxMs: 0 } as never);

/** A HafSQL stand-in: the reader's follows, overlaps, follower counts, mutes. */
function graph({ follows, overlaps, followers, mutes = [] }: {
  follows: { name: string; following: number }[];
  overlaps: { name: string; overlap: number }[];
  followers: Record<string, number>;
  mutes?: string[];
}) {
  return (sql: string) => {
    if (sql.includes("ORDER BY f.block_num")) return follows;
    if (sql.includes("GROUP BY following_name")) return overlaps;
    if (sql.includes("hive_accounts_info_view WHERE name")) return Object.entries(followers).map(([name, count]) => ({ name, followers: count }));
    if (sql.includes("hafsql.mutes")) return mutes.map((name) => ({ name }));
    return [];
  };
}

beforeEach(() => {
  m.hafsql = [];
  m.raw = [];
  m.rawAnswer = [];
  m.updates = [];
  m.finished.mockReset();
  m.answer = () => [];
});

describe("readNetwork", () => {
  it("lets only non-hub follows vote, at most NETWORK.maxFollowsUsed of them, newest first", async () => {
    const follows = [
      { name: "hub", following: NETWORK.hubFollowing + 1 },
      ...Array.from({ length: NETWORK.maxFollowsUsed + 10 }, (_, index) => ({ name: `f${index}`, following: 100 })),
    ];
    m.answer = graph({ follows, overlaps: [], followers: {} });
    const network = await readNetwork(query, "me", ["a"]);
    const aggregate = m.hafsql.find(({ sql }) => sql.includes("GROUP BY"));
    const voters = aggregate?.params[0] as string[];
    expect(voters).toHaveLength(NETWORK.maxFollowsUsed);
    expect(voters).not.toContain("hub");
    expect(voters[0]).toBe("f0");
    expect(network.authors).toEqual({});
  });

  it("drops the reader, accounts they follow (hubs too) or mute, and keeps the rest weighed by popularity", async () => {
    m.answer = graph({
      follows: [
        { name: "hub", following: 5_000 },
        { name: "f1", following: 100 },
        { name: "f2", following: 100 },
      ],
      overlaps: [
        { name: "me", overlap: 9 },
        { name: "hub", overlap: 9 },
        { name: "muted", overlap: 9 },
        { name: "famous", overlap: 2 + NETWORK.minOverlap },
        { name: "niche", overlap: NETWORK.minOverlap },
      ],
      followers: { famous: 50_000, niche: 300 },
      mutes: ["muted"],
    });
    const network = await readNetwork(query, "me", ["niche", "famous"]);
    expect(Object.keys(network.authors)).toEqual(["niche", "famous"]);
    expect(network.overlap.famous).toBe(5);
    expect(network.used).toBe(2);
  });

  it("asks nothing more without voters or authors", async () => {
    m.answer = graph({ follows: [{ name: "hub", following: 9_999 }], overlaps: [], followers: {} });
    await readNetwork(query, "me", ["a"]);
    expect(m.hafsql).toHaveLength(1);
  });

  it("binds every parameter with an explicit cast and a timeout, without retries", async () => {
    m.answer = graph({ follows: [{ name: "f1", following: 10 }], overlaps: [{ name: "x", overlap: 4 }], followers: { x: 500 } });
    await readNetwork(query, "me", ["x"]);
    expect(m.hafsql.length).toBe(4);
    for (const { sql, options } of m.hafsql) {
      expect(sql.match(/\$\d+(?!::)/g)).toBeNull();
      expect(options).toEqual({ timeoutMs: NETWORK.timeoutMs, maxAttempts: 1 });
    }
  });
});

describe("refreshNetworks", () => {
  const now = new Date("2026-12-25T12:00:00Z");

  it("empties opted-out networks, then refreshes due readers and stores what it read", async () => {
    m.rawAnswer = [[{ account: "me" }], [{ author: "niche" }]];
    m.answer = graph({ follows: [{ name: "f1", following: 10 }], overlaps: [{ name: "niche", overlap: 4 }], followers: { niche: 300 } });
    const result = await refreshNetworks(now);
    expect(m.raw[0].sql).toContain("UPDATE interest_profile p SET network = '{}'::jsonb");
    expect(m.raw[0].sql).toContain("NOT r.personalise");
    expect(m.raw[1].sql).toContain("r.personalise IS NOT FALSE");
    expect(m.raw[2].sql).toContain("automated_account");
    expect(m.updates).toEqual([{ where: { account: "me" }, data: { network: { authors: { niche: 1 }, overlap: { niche: 4 }, used: 1 }, networkAt: now } }]);
    expect(result).toMatchObject({ stream: "network", read: 1, written: 1, details: { failed: 0 } });
  });

  it("keeps the stored network when a read fails, and waits a day before retrying", async () => {
    m.rawAnswer = [[{ account: "me" }], [{ author: "niche" }]];
    m.answer = () => {
      throw new Error("statement timeout");
    };
    const result = await refreshNetworks(now);
    expect(m.updates).toEqual([{ where: { account: "me" }, data: { networkAt: now } }]);
    expect(result).toMatchObject({ written: 0, details: { failed: 1 } });
  });

  it("casts every bound value in its own SQL", async () => {
    m.rawAnswer = [[{ account: "me" }], []];
    await refreshNetworks(now);
    for (const { sql, values } of m.raw) {
      const parts = sql.split("?");
      values.forEach((_, index) => expect(parts[index + 1]).toMatch(/^::/));
    }
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The `reblogs` stream on HafSQL: both ids read by operation id from the stored cursor (a month back
 * on the first run), each page's changes and cursor in one commit, the latest operation per reblog
 * winning, and the rebloggers' interest profiles marked for a rebuild. (The chain path writes the
 * same operations through `writeReblogPage`: src/domain/ingest/chain-ingest.test.ts.)
 */

const m = vi.hoisted(() => ({
  cursor: null as string | null,
  pages: [] as unknown[][],
  queries: [] as { sql: string; params: unknown[] }[],
  commits: [] as { expected: string | null; next: string }[],
  stored: [] as { account: string; author: string; permlink: string }[],
  created: [] as unknown[],
  deleted: [] as unknown[],
  dirty: [] as unknown[],
  finished: vi.fn(),
}));

const tx = {
  reblog: {
    findMany: async () => m.stored,
    createMany: async ({ data }: { data: unknown[] }) => {
      m.created.push(...data);
      return { count: data.length };
    },
    deleteMany: async ({ where }: { where: { OR: unknown[] } }) => {
      m.deleted.push(...where.OR);
      return { count: where.OR.length };
    },
  },
  interestProfile: { updateMany: async ({ where }: { where: unknown }) => m.dirty.push(where) },
};

vi.mock("@/server/db", () => ({ getDb: () => ({}) }));
vi.mock("@/domain/ingest/ingest.data", () => ({
  readStreamState: async () => ({ cursor: m.cursor, completedAt: null }),
  meteredHafsql: () => async (sql: string, params: unknown[]) => {
    m.queries.push({ sql, params });
    if (sql.includes("id_from_timestamp")) return [{ id: "1000" }];
    return m.pages.shift() ?? [];
  },
  commitPage: async (_stream: string, expected: string | null, next: string, write: (t: unknown) => Promise<number>) => {
    m.commits.push({ expected, next });
    return write(tx);
  },
  pauseBetweenPages: async () => undefined,
  finishRun: m.finished,
}));

const { ingestReblogs } = await import("./reblog.data");

const at = new Date("2026-12-23T10:00:00Z");
const row = (id: number, account: string, body: Record<string, string>, auths: string[] = [account]) => ({
  id: String(id),
  timestamp: at,
  required_posting_auths: auths,
  json: JSON.stringify(["reblog", { account, ...body }]),
});

beforeEach(() => {
  m.cursor = null;
  m.pages = [];
  m.queries = [];
  m.commits = [];
  m.stored = [];
  m.created = [];
  m.deleted = [];
  m.dirty = [];
  m.finished.mockReset();
});

describe("ingestReblogs", () => {
  it("first run: starts a month back, reads both ids by operation id, stores valid reblogs and marks the rebloggers' profiles", async () => {
    m.pages = [
      [
        row(1001, "bob", { author: "alice", permlink: "x" }),
        row(1002, "carol", { author: "alice", permlink: "x" }, ["dave"]),
        row(1003, "alice", { author: "alice", permlink: "x" }),
      ],
    ];
    const result = await ingestReblogs();
    expect(m.queries[0].params).toEqual([30]);
    const page = m.queries[1];
    expect(page.sql).toContain("FROM hafsql.operation_custom_json_view");
    expect(page.sql).toContain("custom_id = ANY($1::text[])");
    expect(page.sql).toContain("id > $2::bigint");
    expect(page.sql).toContain("ORDER BY id LIMIT $3");
    expect(page.params).toEqual([["follow", "reblog"], "1000", 500]);
    expect(m.commits).toEqual([{ expected: null, next: "1003" }]);
    expect(m.created).toEqual([{ account: "bob", author: "alice", permlink: "x", opId: BigInt(1001), rebloggedAt: at }]);
    expect(m.dirty).toEqual([{ account: { in: ["bob"] } }]);
    expect(result).toMatchObject({ stream: "reblogs", read: 3, written: 1, details: { ignored: 2 } });
    expect(m.finished).toHaveBeenCalledWith("reblogs", expect.objectContaining({ completed: true, count: 1 }));
  });

  it("later runs continue from the cursor; an undo deletes the stored reblog; a reblog then undo in one page stores nothing", async () => {
    m.cursor = "5000";
    m.stored = [{ account: "bob", author: "alice", permlink: "x" }];
    m.pages = [
      [
        row(5001, "bob", { author: "alice", permlink: "x", delete: "delete" }),
        row(5002, "carol", { author: "alice", permlink: "y" }),
        row(5003, "carol", { author: "alice", permlink: "y", delete: "delete" }),
      ],
    ];
    await ingestReblogs();
    expect(m.queries).toHaveLength(1);
    expect(m.queries[0].params[1]).toBe("5000");
    expect(m.deleted).toEqual([{ account: "bob", author: "alice", permlink: "x" }]);
    expect(m.created).toEqual([]);
    expect(m.commits).toEqual([{ expected: "5000", next: "5003" }]);
  });

  it("nothing new: no commit, the run still recorded", async () => {
    m.cursor = "5000";
    await ingestReblogs();
    expect(m.commits).toEqual([]);
    expect(m.finished).toHaveBeenCalledWith("reblogs", expect.objectContaining({ completed: true, count: 0 }));
  });

  it("a full page reads the next one from its last id", async () => {
    m.cursor = "0";
    m.pages = [Array.from({ length: 500 }, (_, index) => row(index + 1, "bob", { author: "alice", permlink: `p${index}` })), []];
    await ingestReblogs();
    expect(m.queries.map(({ params }) => params[1])).toEqual(["0", "500"]);
  });
});

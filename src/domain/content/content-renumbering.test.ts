import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The content stream after comments_table's ids were renumbered under its cursor (2026-12-26): an
 * empty first page triggers the check, the cursor moves to the new numbering by time, and the
 * missed rows are read in the same run.
 */

const m = vi.hoisted(() => ({
  cursor: "138029647" as string | null,
  commits: [] as { expected: string | null; next: string | null }[],
  upserts: [] as number[],
  query: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/db", () => ({ getDb: () => ({ content: { findFirst: m.findFirst, aggregate: async () => ({ _max: { createdAt: null } }) } }) }));
vi.mock("@/domain/ingest/ingest.data", async () => {
  const actual = await vi.importActual<typeof import("@/domain/ingest/ingest.data")>("@/domain/ingest/ingest.data");
  return {
    ...actual,
    meteredHafsql: () => m.query,
    readStreamState: async () => ({ cursor: m.cursor, completedAt: null }),
    commitPage: async (_stream: string, expected: string | null, next: string | null, write: (tx: unknown) => Promise<number>) => {
      if (expected !== m.cursor) throw new Error("conflict");
      m.cursor = next;
      m.commits.push({ expected, next });
      return write({});
    },
    finishRun: async () => undefined,
    pauseBetweenPages: async () => undefined,
    bulkUpsert: async (_tx: unknown, _spec: unknown, rows: readonly object[]) => {
      m.upserts.push(rows.length);
      return rows.length;
    },
  };
});

const { ingestContent } = await import("./content.data");

const post = (id: number) => ({
  id,
  author: "perlyta",
  permlink: `post-${id}`,
  parent_author: "",
  parent_permlink: "hive-1",
  title: "A post",
  body: "Some words.",
  category: "hive-1",
  tags: [],
  metadata: {},
  created: new Date("2026-12-26T02:00:00Z"),
  last_edited: null,
  deleted: false,
  pending_payout_value: "0.000",
  payout: "0.000",
});

beforeEach(() => {
  m.cursor = "138029647";
  m.commits.length = 0;
  m.upserts.length = 0;
  m.query.mockReset();
  m.findFirst.mockReset().mockResolvedValue({ createdAt: new Date("2026-12-26T01:09:57Z") });
});

describe("ingestContent and renumbered ids", () => {
  it("re-anchors by time and reads what it missed, in the same run", async () => {
    m.query.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes("max(id)")) return [{ id: 137873418 }];
      if (sql.includes("ORDER BY created LIMIT 1")) return [{ id: 137868905 }];
      if (sql.includes("WHERE c.id > $1")) return params[0] === "138029647" ? [] : [post(137869223), post(137869300)];
      throw new Error(`unexpected ${sql}`);
    });
    const result = await ingestContent();
    expect(m.findFirst).toHaveBeenCalledWith({ where: { sourceId: 138029647 }, select: { createdAt: true } });
    expect(m.commits[0]).toEqual({ expected: "138029647", next: "137868904" });
    expect(m.cursor).toBe("137869300");
    expect(result).toMatchObject({ read: 2, details: { renumberedFrom: 138029647, tableMaxId: 137873418, reanchoredTo: 137868904 } });
  });

  it("ids fine and nothing new: one extra primary-key query, the cursor stays", async () => {
    m.query.mockImplementation(async (sql: string) => {
      if (sql.includes("max(id)")) return [{ id: 138029700 }];
      if (sql.includes("WHERE c.id > $1")) return [];
      throw new Error(`unexpected ${sql}`);
    });
    const result = await ingestContent();
    expect(m.cursor).toBe("138029647");
    expect(m.commits).toHaveLength(0);
    expect(result.details).toEqual({ pages: 1 });
  });
});

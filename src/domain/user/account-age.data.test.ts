import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The `account-ages` stream on both sources: the same authors in, the same rows out through the one
 * mapper and writer; names a source does not know are not stored (found again next pass).
 */

const m = vi.hoisted(() => ({
  missing: [] as string[],
  limits: [] as number[],
  queries: [] as string[],
  hafsql: [] as { sql: string; names: string[] }[],
  rpc: [] as string[][],
  written: [] as { table: string; rows: unknown[] }[],
  finished: vi.fn(),
}));

const created = { alice: new Date("2026-12-01T08:00:00Z"), bob: new Date("2026-06-30T23:59:59Z") } as Record<string, Date>;

vi.mock("@/server/db", () => ({
  getDb: () => ({
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      m.limits.push(values.at(-1) as number);
      m.queries.push(strings.join("?"));
      return m.missing.map((author) => ({ author }));
    },
  }),
}));
vi.mock("@/domain/ingest/ingest.data", () => ({
  meteredHafsql: () => async (sql: string, [names]: [string[]]) => {
    m.hafsql.push({ sql, names });
    return names.filter((name) => created[name]).map((name) => ({ name, created_at: created[name] }));
  },
  inTransaction: async (write: (tx: unknown) => Promise<number>) => write({}),
  bulkUpsert: async (_tx: unknown, spec: { table: string }, rows: unknown[]) => {
    m.written.push({ table: spec.table, rows });
    return rows.length;
  },
  finishRun: m.finished,
}));
vi.mock("@/server/hive-rpc", () => ({
  hiveRpc: {
    call: async (method: string, [names]: [string[]], schema: { parse: (value: unknown) => unknown }) => {
      expect(method).toBe("condenser_api.get_accounts");
      m.rpc.push(names);
      // As a node answers: chain times without a zone mark.
      return schema.parse(names.filter((name) => created[name]).map((name) => ({ name, created: created[name].toISOString().slice(0, 19) })));
    },
  },
}));

const { ingestAccountAges, ingestAccountAgesFromChain } = await import("./account-age.data");
const { ACCOUNT_AGE_INGEST } = await import("./account-age");

beforeEach(() => {
  m.missing = ["alice", "bob", "ghost"];
  m.limits = [];
  m.queries = [];
  m.hafsql = [];
  m.rpc = [];
  m.written = [];
  m.finished.mockReset();
});

const expected = [
  { account: "alice", created_at: created.alice },
  { account: "bob", created_at: created.bob },
];

describe("the account-ages stream", () => {
  it("HafSQL: hivemind's account rows by name, stored once per author, the unknown left for later", async () => {
    const result = await ingestAccountAges();
    expect(m.limits).toEqual([ACCOUNT_AGE_INGEST.maxPerPass]);
    expect(m.hafsql).toHaveLength(1);
    expect(m.hafsql[0].sql).toContain("hivemind_app.hive_accounts WHERE name = ANY");
    expect(m.written).toEqual([{ table: "account_age", rows: expected }]);
    expect(result).toMatchObject({ stream: "account-ages", read: 3, written: 2, details: { notFound: 1 } });
    expect(m.finished).toHaveBeenCalledWith("account-ages", expect.objectContaining({ completed: true, count: 2 }));
  });

  it("chain: condenser_api.get_accounts gives the same rows through the same writer", async () => {
    const result = await ingestAccountAgesFromChain();
    expect(m.rpc).toEqual([["alice", "bob", "ghost"]]);
    expect(m.written).toEqual([{ table: "account_age", rows: expected }]);
    expect(result).toMatchObject({ stream: "account-ages", written: 2, details: { notFound: 1, rpcCalls: 1 } });
  });

  it("batches the names: 1,000 per HafSQL query, 100 per API call", async () => {
    m.missing = Array.from({ length: 1_050 }, (_, index) => `user${index}`);
    await ingestAccountAges();
    expect(m.hafsql.map(({ names }) => names.length)).toEqual([1_000, 50]);
    await ingestAccountAgesFromChain();
    expect(m.rpc).toHaveLength(11);
    expect(m.rpc.every((names) => names.length <= ACCOUNT_AGE_INGEST.rpcBatch)).toBe(true);
  });

  it("does nothing when every author has a row", async () => {
    m.missing = [];
    const result = await ingestAccountAges();
    expect(m.hafsql).toEqual([]);
    expect(result).toMatchObject({ read: 0, written: 0 });
  });
});

describe("who gets an age", () => {
  it("authors of mirrored content first, then the window's likers and readers, for the counted-reader rule", async () => {
    await ingestAccountAges();
    expect(m.queries[0]).toContain("FROM content c");
    expect(m.queries[0]).toContain("SELECT r.account, NULL FROM (");
    expect(m.queries[0]).not.toContain("interest_profile");
    expect(m.queries[0]).toContain("ORDER BY newest DESC NULLS LAST");
  });
});

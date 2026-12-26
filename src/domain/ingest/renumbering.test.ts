import { beforeEach, describe, expect, it, vi } from "vitest";

import { isRenumbered, REANCHOR_OVERLAP_MS } from "./ingest";

/**
 * comments_table ids renumbered under a stream's cursor (the public node, 2026-12-26 ~01:10 UTC: the
 * post our cursor 138029647 pointed at became id 137869223, and the table's max id stayed below the
 * cursor). Detection and the re-anchor by time.
 */

vi.mock("@/server/db", () => ({ getDb: () => ({}) }));
vi.mock("@/server/hafsql", () => ({ hafsql: { query: vi.fn() } }));

const { reanchorIfRenumbered } = await import("./ingest.data");
type MeteredQuery = Parameters<typeof reanchorIfRenumbered>[0];

/** A HafSQL stand-in answering the two queries the re-anchor makes. */
function fakeQuery({ maxId, firstIdAfter }: { maxId: number | null; firstIdAfter: number | null }) {
  const calls: { sql: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("max(id)")) return [{ id: maxId }];
    if (sql.includes("created >")) return firstIdAfter === null ? [] : [{ id: firstIdAfter }];
    throw new Error(`unexpected ${sql}`);
  });
  return { query: query as unknown as MeteredQuery, calls };
}

describe("isRenumbered", () => {
  it("the table's max id below the cursor", () => {
    expect(isRenumbered("138029647", 137873418)).toBe(true);
    expect(isRenumbered("138029647", 138029647)).toBe(false);
    expect(isRenumbered("138029647", 138029700)).toBe(false);
    expect(isRenumbered("138029647", null)).toBe(false);
  });
});

describe("reanchorIfRenumbered", () => {
  const lastRowAt = new Date("2026-12-26T01:09:57Z");
  beforeEach(() => vi.clearAllMocks());

  it("ids fine: one primary-key query, no change", async () => {
    const { query, calls } = fakeQuery({ maxId: 138029700, firstIdAfter: null });
    const lastRow = vi.fn(async () => lastRowAt);
    expect(await reanchorIfRenumbered(query, "138029647", lastRow)).toBeNull();
    expect(calls).toHaveLength(1);
    expect(lastRow).not.toHaveBeenCalled();
  });

  it("renumbered: continues from the first comment after the last row's time minus the overlap", async () => {
    const { query, calls } = fakeQuery({ maxId: 137873418, firstIdAfter: 137868905 });
    expect(await reanchorIfRenumbered(query, "138029647", async () => lastRowAt)).toEqual({ cursor: "137868904", maxId: 137873418 });
    expect(calls[1].params).toEqual([new Date(lastRowAt.getTime() - REANCHOR_OVERLAP_MS).toISOString()]);
  });

  it("renumbered and no row to anchor on: starts from the backfill window instead", async () => {
    const { query, calls } = fakeQuery({ maxId: 137873418, firstIdAfter: 137000000 });
    expect((await reanchorIfRenumbered(query, "138029647", async () => null))?.cursor).toBe("136999999");
    expect(calls).toHaveLength(2);
  });
});

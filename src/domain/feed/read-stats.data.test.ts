import { beforeEach, describe, expect, it, vi } from "vitest";

/** The `read-stats` stream: one rewrite of `post_read_stats` from reading events, counts only. */

const m = vi.hoisted(() => ({ executed: [] as string[], statements: [] as { strings: readonly string[]; values: unknown[] }[], finished: vi.fn() }));

vi.mock("@/domain/ingest/ingest.data", () => ({
  inTransaction: async (write: (tx: unknown) => Promise<number>) =>
    write({
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        m.executed.push(strings.join("?"));
        m.statements.push({ strings: [...strings], values });
        return 3;
      },
    }),
  finishRun: m.finished,
}));

const { rebuildReadStats } = await import("./read-stats.data");

beforeEach(() => {
  m.executed = [];
  m.statements = [];
  m.finished.mockReset();
});

describe("rebuildReadStats", () => {
  it("rewrites the table from scratch, so a cleared history drops out at the next pass", async () => {
    const result = await rebuildReadStats(new Date("2026-12-25T12:00:00Z"));
    expect(m.executed[0]).toContain("DELETE FROM post_read_stats");
    expect(m.executed[1]).toContain("INSERT INTO post_read_stats");
    expect(result.written).toBe(3);
  });

  it("stores counts only, leaves out authors' own events and accounts with personalisation off", () => {
    return rebuildReadStats().then(() => {
      const insert = m.executed[1];
      expect(insert).toContain("e.account <> e.author");
      expect(insert).toMatch(/NOT EXISTS \(SELECT 1 FROM reading_preference p WHERE p\.account = e\.account AND NOT p\.personalise\)/);
      expect(insert).toMatch(/INSERT INTO post_read_stats \(content_id, readers, opens, completion_sum, updated_at\)/);
    });
  });

  it("casts every non-integer number it binds (Postgres would type a bare parameter as the integer column next to it)", async () => {
    await rebuildReadStats();
    const unsafe = m.statements.flatMap(({ strings, values }) =>
      values.flatMap((value, index) =>
        typeof value === "number" && !Number.isInteger(value) && !/^::(float8|double precision|numeric|real)\b/.test(strings[index + 1] ?? "")
          ? [value]
          : [],
      ),
    );
    expect(m.statements.some(({ values }) => values.some((value) => typeof value === "number" && !Number.isInteger(value)))).toBe(true);
    expect(unsafe).toEqual([]);
  });
});

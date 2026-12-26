import { beforeEach, describe, expect, it, vi } from "vitest";

/** The `read-stats` stream: one rewrite of `post_read_stats` from reading events, counts only. */

const m = vi.hoisted(() => ({ executed: [] as string[], finished: vi.fn() }));

vi.mock("@/domain/ingest/ingest.data", () => ({
  inTransaction: async (write: (tx: unknown) => Promise<number>) =>
    write({
      $executeRaw: async (strings: TemplateStringsArray) => {
        m.executed.push(strings.join("?"));
        return 3;
      },
    }),
  finishRun: m.finished,
}));

const { rebuildReadStats } = await import("./read-stats.data");

beforeEach(() => {
  m.executed = [];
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
});

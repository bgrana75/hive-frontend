import { beforeEach, describe, expect, it, vi } from "vitest";

/** The measurement report's query: aggregates per day and source, no account in the output. */

const m = vi.hoisted(() => ({ sql: "", values: [] as unknown[], rows: [] as unknown[] }));

vi.mock("@/server/db", () => ({
  getDb: () => ({
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      m.sql = strings.join("?");
      m.values = values;
      return m.rows;
    },
  }),
}));

const { readFeedMeasurement } = await import("./feed-measurement.data");

const row = (day: string, overrides: Record<string, unknown> = {}) => ({
  day: new Date(`${day}T00:00:00Z`),
  source: "hot",
  readers: 8,
  impressions: 100,
  opens: 20,
  completion_sum: 10,
  completion_count: 20,
  likes: 3,
  comments: 1,
  follows: 0,
  new_author: 40,
  ...overrides,
});

beforeEach(() => {
  m.rows = [];
});

describe("readFeedMeasurement", () => {
  it("groups by day and source only, so no account leaves the database", async () => {
    await readFeedMeasurement(7, new Date("2027-01-10T12:00:00Z"));
    expect(m.sql).toMatch(/GROUP BY day, source\s+ORDER BY day DESC, source$/);
    expect(m.sql).toContain("count(DISTINCT account)::int AS readers");
    expect(m.sql).not.toMatch(/SELECT\s+account/);
    expect(m.values).toContainEqual(new Date("2027-01-04T00:00:00Z"));
  });

  it("counts impressions (the author's own left out), and new authors as never responded to before the day", async () => {
    await readFeedMeasurement(null);
    expect(m.sql).toContain("e.account <> e.author");
    expect(m.sql).toContain("HAVING bool_or(e.kind = 'impression')");
    expect(m.sql).toContain("FROM bookmark b WHERE b.account = u.account AND b.author = u.author AND b.created_at < u.day");
    expect(m.sql).toContain("p.kind IN ('open', 'dwell', 'gallery') AND p.created_at < u.day");
  });

  it("attributes each unit (and its open) to the list of its first impression that day", async () => {
    await readFeedMeasurement(null);
    expect(m.sql).toContain("? AS source,");
    expect(m.sql).toContain("SELECT u.day, u.account, u.opened, u.source,");
  });

  it("gives comments only for days the reply mirror still holds", async () => {
    m.rows = [row("2027-01-09"), row("2026-12-20")];
    const days = await readFeedMeasurement(30, new Date("2027-01-10T12:00:00Z"));
    expect(days[0]).toEqual(expect.objectContaining({ day: "2027-01-09", commentsPer100: 1 }));
    expect(days[1]).toEqual(expect.objectContaining({ day: "2026-12-20", commentsPer100: null }));
  });
});

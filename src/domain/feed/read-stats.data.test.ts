import { beforeEach, describe, expect, it, vi } from "vitest";

import { COUNTED_READER } from "@/domain/feed/feed";
import { READING } from "@/domain/interest-profile/interest-profile";

/** The `read-stats` stream: one rewrite of `post_read_stats` from reading events, counts only. */

/** A tagged template's strings and values with nested SQL fragments (objects with `strings` and `values`) spliced in, as Prisma does. */
function flatten(strings: readonly string[], values: readonly unknown[]): { strings: string[]; values: unknown[] } {
  const out = { strings: [strings[0]], values: [] as unknown[] };
  values.forEach((value, index) => {
    if (typeof value === "object" && value !== null && "strings" in value && "values" in value) {
      const inner = flatten((value as { strings: string[] }).strings, (value as { values: unknown[] }).values);
      out.strings[out.strings.length - 1] += inner.strings[0];
      out.strings.push(...inner.strings.slice(1));
      out.values.push(...inner.values);
      out.strings[out.strings.length - 1] += strings[index + 1];
    } else {
      out.values.push(value);
      out.strings.push(strings[index + 1]);
    }
  });
  return out;
}

const m = vi.hoisted(() => ({ executed: [] as string[], statements: [] as { strings: readonly string[]; values: unknown[] }[], finished: vi.fn() }));

vi.mock("@/domain/ingest/ingest.data", () => ({
  inTransaction: async (write: (tx: unknown) => Promise<number>) =>
    write({
      // Nested fragments (READING_SQL) flattened as Prisma does, so the checks see the whole statement.
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const flat = flatten(strings, values);
        m.executed.push(flat.strings.join("?"));
        m.statements.push({ strings: [...flat.strings], values: flat.values });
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

  it("counts only counted readers, judged at their first event on the post (COUNTED_READER)", async () => {
    await rebuildReadStats();
    const insert = m.executed[1];
    expect(insert).toContain("min(e.created_at) AS first_at");
    expect(insert).toContain("FROM account_age ra WHERE ra.account = r.account");
    expect(insert).toContain("ra.created_at <= r.first_at - make_interval(days => ?::int)");
    expect(insert).toContain("NOT EXISTS (SELECT 1 FROM automated_account ra_auto WHERE ra_auto.account = r.account)");
    expect(m.statements[1].values).toContain(COUNTED_READER.minAccountAgeDays);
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

  it("measures completion with the profile's one rule: dwell capped, over the expected time with its floor (READING_SQL)", async () => {
    await rebuildReadStats();
    const insert = m.statements[1];
    expect(insert.strings.join("?")).toContain("GREATEST(?::float8, ");
    expect(insert.values).toContain(READING.minExpectedMs);
    expect(insert.values).toContain(READING.maxDwellMs);
    expect(insert.values).toContain(60_000 / READING.wordsPerMinute);
  });
});

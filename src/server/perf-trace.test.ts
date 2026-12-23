import { describe, expect, it } from "vitest";

import { sqlLabel } from "./perf-trace";

describe("sqlLabel", () => {
  it("names the tables a statement reads, without parameters", () => {
    expect(sqlLabel(`SELECT v.name FROM hivemind_app.hive_accounts_view v WHERE v.name = $1`)).toBe("hivemind_app.hive_accounts_view");
    expect(sqlLabel(`SELECT "public"."content"."id" FROM "public"."content" LEFT JOIN "public"."community" m ON true`)).toBe("content+community");
  });

  it("skips unnest and CTE names, and keeps at most three tables", () => {
    expect(sqlLabel(`SELECT 1 FROM unnest($1::text[]) AS k JOIN a.one ON 1 JOIN a.two ON 1 JOIN a.three ON 1 JOIN a.four ON 1`)).toBe("a.one+a.two+a.three");
  });

  it("falls back to the statement's first words", () => {
    expect(sqlLabel("SELECT 1")).toBe("SELECT 1");
  });
});

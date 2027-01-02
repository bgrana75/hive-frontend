import { describe, expect, it } from "vitest";

import { minRawReputation } from "@/domain/user/user";

import { COUNTED_READER } from "./feed";
import { HOT_INPUT_COLUMNS } from "./hot-inputs.data";

/** The counted-reader rule's SQL twin, as Hot's likes read it (COUNTED_READER, feed.ts). */

describe("countedReaderSql in Hot's likes", () => {
  it("counts a like only from an account of known age a week old at the like, above the reputation floor, not automated", () => {
    expect(HOT_INPUT_COLUMNS.sql).toContain("FROM account_age ra WHERE ra.account = k.account");
    expect(HOT_INPUT_COLUMNS.sql).toContain("ra.created_at <= k.liked_at - make_interval(days => ?::int)");
    expect(HOT_INPUT_COLUMNS.sql).toContain("ra.reputation IS NULL OR ra.reputation >= ?::bigint");
    expect(HOT_INPUT_COLUMNS.sql).toContain("NOT EXISTS (SELECT 1 FROM automated_account ra_auto WHERE ra_auto.account = k.account)");
    expect(HOT_INPUT_COLUMNS.values).toEqual(expect.arrayContaining([COUNTED_READER.minAccountAgeDays, minRawReputation(COUNTED_READER.minReputation)]));
  });

  it("still leaves out self-likes", () => {
    expect(HOT_INPUT_COLUMNS.sql).toContain("k.account <> c.author");
  });
});

import { describe, expect, it } from "vitest";

import { accountAgeDays, toAccountAgeRows, toReputationRows } from "./account-age";

describe("toAccountAgeRows", () => {
  it("keeps the names asked about that the source knew, in order, and nothing else", () => {
    const created = new Date("2026-12-01T08:00:00Z");
    const rows = toAccountAgeRows(["alice", "bob", "carol"], new Map([
      ["carol", created],
      ["alice", created],
      ["mallory", created],
    ]));
    expect(rows).toEqual([
      { account: "alice", created_at: created },
      { account: "carol", created_at: created },
    ]);
  });

  it("leaves out an invalid date rather than storing it", () => {
    expect(toAccountAgeRows(["alice"], new Map([["alice", new Date("nope")]]))).toEqual([]);
  });
});

describe("accountAgeDays", () => {
  it("counts whole days, 0 on the first day and never negative", () => {
    const asOf = new Date("2026-12-23T10:00:00Z");
    expect(accountAgeDays(new Date("2026-12-23T01:00:00Z"), asOf)).toBe(0);
    expect(accountAgeDays(new Date("2026-12-22T10:00:00Z"), asOf)).toBe(1);
    expect(accountAgeDays(new Date("2026-11-23T10:00:01Z"), asOf)).toBe(29);
    expect(accountAgeDays(new Date("2026-12-24T00:00:00Z"), asOf)).toBe(0);
  });
});

describe("toReputationRows", () => {
  it("keeps integral raw reputations of the names asked about, with the read time", () => {
    const at = new Date("2026-12-25T00:00:00Z");
    const answered = new Map([
      ["alice", "123456789012"],
      ["bob", "-38062846107"],
      ["carol", "not-a-number"],
      ["stranger", "1"],
    ]);
    expect(toReputationRows(["alice", "bob", "carol", "ghost"], answered, at)).toEqual([
      { account: "alice", reputation: "123456789012", reputation_at: at },
      { account: "bob", reputation: "-38062846107", reputation_at: at },
    ]);
  });
});

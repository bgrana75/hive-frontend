import { describe, expect, it } from "vitest";

import { decodeUserListCursor, encodeUserListCursor, keRatio, profileMetadata, minRawReputation, profileWebsite, reputationScore } from "./user";

describe("profileWebsite", () => {
  it("keeps http(s) links and labels them without scheme, www and trailing slash", () => {
    expect(profileWebsite("https://www.example.com/")).toEqual({ href: "https://www.example.com/", label: "example.com" });
    expect(profileWebsite("http://blog.example.org/me?x=1")).toEqual({ href: "http://blog.example.org/me?x=1", label: "blog.example.org/me?x=1" });
  });

  it("gives a bare host https", () => {
    expect(profileWebsite(" example.com ")).toEqual({ href: "https://example.com/", label: "example.com" });
  });

  it("drops anything that is not a plain web link", () => {
    for (const value of ["javascript:alert(1)", "data:text/html,x", "mailto:a@b.c", "https://user:pw@example.com", "localhost", "a b.com", "", undefined]) {
      expect(profileWebsite(value)).toBeNull();
    }
    expect(profileWebsite(`https://example.com/${"a".repeat(300)}`)).toBeNull();
  });
});

describe("profileMetadata", () => {
  const posting = JSON.stringify({ profile: { name: "  Erika  H. ", about: "line one\nline two\u0007", cover_image: "https://files.peakd.com/c.jpg" } });
  const legacy = JSON.stringify({ profile: { name: "Old name", location: "Lisbon", website: "erika.example" } });

  it("reads the posting metadata first and fills gaps from the older json_metadata", () => {
    const meta = profileMetadata(posting, legacy);
    expect(meta.displayName).toBe("Erika H.");
    expect(meta.about).toBe("line one line two");
    expect(meta.location).toBe("Lisbon");
    expect(meta.website).toEqual({ href: "https://erika.example/", label: "erika.example" });
    expect(meta.coverUrl).toMatch(/^https:\/\/images\.hive\.blog\//);
  });

  it("survives missing, broken and hostile metadata", () => {
    const empty = { displayName: null, about: null, location: null, website: null, coverUrl: null };
    expect(profileMetadata(null, null)).toEqual(empty);
    expect(profileMetadata("{not json", "[]")).toEqual(empty);
    expect(profileMetadata(JSON.stringify({ profile: { name: 42, about: { x: 1 } } }), null)).toEqual(empty);
    expect(profileMetadata(JSON.stringify({ profile: "nope" }), null)).toEqual(empty);
  });

  it("cuts long fields", () => {
    const meta = profileMetadata(JSON.stringify({ profile: { name: "n".repeat(100), about: "a".repeat(1000) } }), null);
    expect(meta.displayName).toHaveLength(40);
    expect(meta.about).toHaveLength(300);
  });
});

describe("keRatio", () => {
  const big = (value: number | string) => BigInt(value);

  it("is lifetime author plus curation rewards over the HP the account holds (all in milli-HIVE)", () => {
    // libertycrypto27 on 2026-12-28: 87,129.544 + 28,120.835 HIVE earned, 134,979.8 HP held.
    expect(keRatio({ postingRewards: big(87_129_544), curationRewards: big(28_120_835) }, big(134_979_800))).toBeCloseTo(0.854, 3);
    expect(keRatio({ postingRewards: big(3_000), curationRewards: big(1_000) }, big(2_000))).toBe(2);
  });

  it("is 0 for an account that earned nothing yet, and null when it holds no HP (undefined, shown as nothing)", () => {
    expect(keRatio({ postingRewards: big(0), curationRewards: big(0) }, big(15_000))).toBe(0);
    expect(keRatio({ postingRewards: big(5_000), curationRewards: big(0) }, big(0))).toBeNull();
    expect(keRatio({ postingRewards: big(0), curationRewards: big(0) }, big(0))).toBeNull();
  });

  it("reads exact integers past 2^53 without losing the ratio", () => {
    expect(keRatio({ postingRewards: big("9007199254740993"), curationRewards: big(0) }, big("9007199254740993"))).toBe(1);
  });
});

describe("reputationScore", () => {
  it("follows the usual Hive formula, rounded down", () => {
    expect(reputationScore("4307697752845738")).toBe(84);
    expect(reputationScore("0")).toBe(25);
    expect(reputationScore(1_000_000)).toBe(25);
    expect(reputationScore("-10000000000")).toBe(16);
    expect(reputationScore("not a number")).toBe(25);
  });
});

describe("user list cursor", () => {
  it("round-trips and rejects anything else", () => {
    expect(decodeUserListCursor(encodeUserListCursor({ blockNum: 99_000_000, id: 1234 }))).toEqual({ blockNum: 99_000_000, id: 1234 });
    for (const value of ["", "1", "1.2.3", "-1.2", "a.b", "99999999999.1", "3000000000.1", null, undefined]) {
      expect(decodeUserListCursor(value)).toBeNull();
    }
  });
});

describe("minRawReputation", () => {
  it("is the lowest raw value whose display score reaches the floor (the inverse of reputationScore)", () => {
    for (const score of [10, 24, 25, 26, 40, 60]) {
      const raw = minRawReputation(score);
      expect(reputationScore(raw)).toBeGreaterThanOrEqual(score);
      expect(reputationScore(raw - Math.max(1, Math.abs(raw) * 1e-6))).toBeLessThan(score);
    }
    expect(minRawReputation(25)).toBe(-1_000_000_000);
  });
});

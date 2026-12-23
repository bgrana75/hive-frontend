import { describe, expect, it } from "vitest";

import { communityRules, directoryPage, directoryQuery, sortCommunitiesByTitle, toCommunityRef } from "./community";

describe("toCommunityRef", () => {
  it("carries the title, URL and avatar", () => {
    expect(toCommunityRef("hive-194913", "Photography Lovers")).toEqual({
      name: "hive-194913",
      title: "Photography Lovers",
      url: "/c/hive-194913",
      avatarUrl: "https://images.hive.blog/u/hive-194913/avatar/small",
    });
  });

  it("falls back to the name when the title is missing or blank", () => {
    expect(toCommunityRef("hive-1", null).title).toBe("hive-1");
    expect(toCommunityRef("hive-1", "  ").title).toBe("hive-1");
  });
});

describe("communityRules", () => {
  it("takes one rule per non-empty line, without the author's numbering or bullets", () => {
    expect(communityRules("1. Be kind\n\n2) No spam\n- Tag your posts\n• English only\nPlain rule\r\n")).toEqual([
      "Be kind",
      "No spam",
      "Tag your posts",
      "English only",
      "Plain rule",
    ]);
  });

  it("keeps numbers that are part of the text", () => {
    expect(communityRules("2026 rules apply\n10x posts are spam")).toEqual(["2026 rules apply", "10x posts are spam"]);
  });

  it("has no rules for empty or missing text", () => {
    expect(communityRules(null)).toEqual([]);
    expect(communityRules("  \n ")).toEqual([]);
  });
});

describe("directoryQuery and directoryPage", () => {
  it("trims and bounds the filter, and drops LIKE wildcards", () => {
    expect(directoryQuery("  photo  ")).toBe("photo");
    expect(directoryQuery("100%\\")).toBe("100");
    expect(directoryQuery("x".repeat(100))).toHaveLength(60);
    expect(directoryQuery(["a"])).toBe("");
  });

  it("reads whole page numbers from 1, anything else is page 1", () => {
    expect(directoryPage("3")).toBe(3);
    expect(directoryPage("0")).toBe(1);
    expect(directoryPage("-2")).toBe(1);
    expect(directoryPage("2.5")).toBe(1);
    expect(directoryPage("99999")).toBe(1);
    expect(directoryPage(undefined)).toBe(1);
  });
});

describe("sortCommunitiesByTitle", () => {
  it("orders by title A to Z, ignoring case and accents, then by name, without changing the input", () => {
    const input = [
      toCommunityRef("hive-3", "zebra"),
      toCommunityRef("hive-2", "Élan"),
      toCommunityRef("hive-9", "apple"),
      toCommunityRef("hive-1", "Apple"),
      toCommunityRef("hive-4", "Bees"),
    ];
    expect(sortCommunitiesByTitle(input).map((community) => community.name)).toEqual(["hive-1", "hive-9", "hive-4", "hive-2", "hive-3"]);
    expect(input[0].name).toBe("hive-3");
  });
});

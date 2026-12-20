import { describe, expect, it } from "vitest";

import { toCommunityRef } from "./community";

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

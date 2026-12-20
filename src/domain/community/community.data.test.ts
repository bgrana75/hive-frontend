import { describe, expect, it } from "vitest";

import { toCommunityRecord, toCommunitySummary } from "./community.data";

type Row = Parameters<typeof toCommunityRecord>[0];

const row: Row = {
  id: 1,
  name: "hive-124838",
  title: "Snaps",
  about: "Short posts",
  description: "Long description",
  lang: "en",
  is_nsfw: false,
  subscribers: 1200,
  num_authors: 300,
  rank: 12,
  created_at: new Date("2024-10-04T10:00:00Z"),
};

describe("toCommunityRecord", () => {
  it("maps a hivemind community row", () => {
    expect(toCommunityRecord(row)).toEqual({
      name: "hive-124838",
      title: "Snaps",
      about: "Short posts",
      description: "Long description",
      lang: "en",
      isNsfw: false,
      subscribers: 1200,
      numAuthors: 300,
      rank: 12,
      createdAt: row.created_at,
    });
  });

  it("fills gaps: title falls back to the name, lang is trimmed or null", () => {
    expect(
      toCommunityRecord({
        ...row,
        title: "  ",
        about: null,
        description: null,
        lang: "  ",
        is_nsfw: null,
        subscribers: null,
        num_authors: null,
        rank: null,
      }),
    ).toMatchObject({
      title: "hive-124838",
      about: "",
      description: "",
      lang: null,
      isNsfw: false,
      subscribers: 0,
      numAuthors: 0,
      rank: 0,
    });
    expect(toCommunityRecord({ ...row, lang: "ES" }).lang).toBe("es");
  });
});

describe("toCommunitySummary", () => {
  it("adds the subscriber count to the community reference", () => {
    expect(toCommunitySummary({ name: "hive-194913", title: "Photography Lovers", subscribers: 26259 })).toEqual({
      name: "hive-194913",
      title: "Photography Lovers",
      url: "/c/hive-194913",
      avatarUrl: "https://images.hive.blog/u/hive-194913/avatar/small",
      subscribers: 26259,
    });
  });
});

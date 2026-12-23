import { describe, expect, it } from "vitest";

import { toCommunityExtras, toCommunityProfileBase, toCommunityRecord, toCommunitySummary } from "./community.data";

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

describe("toCommunityExtras", () => {
  it("maps rules, the team (owner, admin, mod only, flair trimmed) and pinned keys", () => {
    expect(
      toCommunityExtras({
        flag_text: "1. Be kind\n2. No spam",
        team: [
          { account: "hive-1", role: "owner", title: "" },
          { account: "alice", role: "mod", title: " Curator " },
          { account: "bob", role: "member", title: null },
        ],
        pinned: [{ author: "alice", permlink: "rules" }],
      }),
    ).toEqual({
      rules: ["Be kind", "No spam"],
      team: [
        { user: expect.objectContaining({ name: "hive-1", profileUrl: "/@hive-1" }), role: "owner", title: null },
        { user: expect.objectContaining({ name: "alice" }), role: "mod", title: "Curator" },
      ],
      pinned: [{ author: "alice", permlink: "rules" }],
    });
  });

  it("treats missing aggregates as empty", () => {
    expect(toCommunityExtras({ flag_text: null, team: null, pinned: null })).toEqual({ rules: [], team: [], pinned: [] });
  });
});

describe("toCommunityProfileBase", () => {
  const stored = {
    name: "hive-1",
    title: "One",
    subscribers: 5,
    about: " About ",
    numAuthors: 2,
    description: "  **Long** text ",
    lang: "en",
    createdAt: new Date("2020-01-02T03:04:05Z"),
  };

  it("renders the description once, with the larger picture for the header", () => {
    const render = (body: string) => `<p>${body}</p>`;
    expect(toCommunityProfileBase(stored, render)).toEqual({
      name: "hive-1",
      title: "One",
      url: "/c/hive-1",
      avatarUrl: "https://images.hive.blog/u/hive-1/avatar/medium",
      subscribers: 5,
      about: "About",
      activeAuthors: 2,
      descriptionHtml: "<p>**Long** text</p>",
      lang: "en",
      createdAt: "2020-01-02T03:04:05.000Z",
    });
  });

  it("leaves an empty description empty, without rendering", () => {
    expect(toCommunityProfileBase({ ...stored, description: "   " }, () => "rendered").descriptionHtml).toBe("");
  });
});

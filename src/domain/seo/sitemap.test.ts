import { describe, expect, it } from "vitest";

import { LEGAL } from "@/config/legal";

import {
  ALL_SITEMAP_IDS,
  communityEntry,
  landingEntries,
  listedSitemapIds,
  MAX_POST_SITEMAPS,
  parseSitemapId,
  postEntry,
  POSTS_PER_SITEMAP,
  profileEntry,
  sitemapIndexXml,
  topicEntry,
} from "./sitemap";

describe("sitemap chunking", () => {
  it("lists the single sitemaps and only the posts chunks that hold posts", () => {
    expect(listedSitemapIds(0)).toEqual(["static", "communities", "topics", "profiles"]);
    expect(listedSitemapIds(1)).toContain("posts-0");
    expect(listedSitemapIds(POSTS_PER_SITEMAP).filter((id) => id.startsWith("posts-"))).toEqual(["posts-0"]);
    expect(listedSitemapIds(POSTS_PER_SITEMAP + 1).filter((id) => id.startsWith("posts-"))).toEqual(["posts-0", "posts-1"]);
    expect(listedSitemapIds(10_000_000).filter((id) => id.startsWith("posts-"))).toHaveLength(MAX_POST_SITEMAPS);
  });

  it("serves every id it may list, and nothing else", () => {
    for (const id of listedSitemapIds(10_000_000)) expect(ALL_SITEMAP_IDS).toContain(id);
    for (const id of ALL_SITEMAP_IDS) expect(parseSitemapId(id), id).not.toBeNull();
    expect(parseSitemapId("posts-3")).toEqual({ kind: "posts", chunk: 3 });
    expect(parseSitemapId("static")).toEqual({ kind: "static" });
    for (const id of [`posts-${MAX_POST_SITEMAPS}`, "posts-", "posts--1", "posts-01x", "snaps", "", "../static"]) {
      expect(parseSitemapId(id), id).toBeNull();
    }
  });
});

describe("sitemap entries", () => {
  it("maps rows to absolute URLs through routes, with lastmod from the data", () => {
    expect(postEntry({ author: "alice", permlink: "a-post", createdAt: "2026-12-20T10:00:00.000Z", editedAt: null })).toEqual({
      url: "https://hivebr.app/@alice/a-post",
      lastModified: "2026-12-20T10:00:00.000Z",
    });
    expect(postEntry({ author: "alice", permlink: "a-post", createdAt: "2026-12-20T10:00:00.000Z", editedAt: "2026-12-21T10:00:00.000Z" }).lastModified).toBe(
      "2026-12-21T10:00:00.000Z",
    );
    expect(communityEntry({ name: "hive-123456", lastPostAt: "2026-12-22T00:00:00.000Z" }).url).toBe("https://hivebr.app/c/hive-123456");
    expect(topicEntry({ tag: "photography", lastPostAt: "2026-12-22T00:00:00.000Z" }).url).toBe("https://hivebr.app/t/photography");
    expect(profileEntry({ account: "alice", lastPostAt: "2026-12-22T00:00:00.000Z" }).url).toBe("https://hivebr.app/@alice");
  });

  it("lists the landing pages with their language alternates, and no date where we have none", () => {
    const entries = landingEntries({ posts: "2026-12-24T00:00:00.000Z", videos: null, snaps: "2026-12-23T00:00:00.000Z" });
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://hivebr.app/",
      "https://hivebr.app/snaps",
      "https://hivebr.app/videos",
      "https://hivebr.app/videos/shorts",
      "https://hivebr.app/communities",
      "https://hivebr.app/witnesses",
      "https://hivebr.app/proposals",
      "https://hivebr.app/privacy",
      "https://hivebr.app/terms",
    ]);
    expect(entries[7].lastModified).toBe(`${LEGAL.effectiveDate}T00:00:00.000Z`);
    expect(entries[5]).not.toHaveProperty("lastModified");
    expect(entries[8].alternates?.languages).toMatchObject({ es: "https://hivebr.app/es/terms", "x-default": "https://hivebr.app/terms" });
    expect(entries[0].lastModified).toBe("2026-12-24T00:00:00.000Z");
    expect(entries[2]).not.toHaveProperty("lastModified");
    expect(entries[1].alternates?.languages).toMatchObject({ "pt-BR": "https://hivebr.app/pt-BR/snaps", "x-default": "https://hivebr.app/snaps" });
  });

  it("writes the index with every child's URL", () => {
    const xml = sitemapIndexXml(["static", "posts-0"]);
    expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://hivebr.app/sitemaps/sitemap/static.xml</loc>");
    expect(xml).toContain("<loc>https://hivebr.app/sitemaps/sitemap/posts-0.xml</loc>");
  });
});

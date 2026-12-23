import { describe, expect, it } from "vitest";

import { CAPS } from "@/domain/feed/feed";

import {
  directJumpOf,
  explainSearchScore,
  orderSearchResults,
  pageOfList,
  parseSearchPage,
  parseSearchSort,
  parseSearchType,
  SEARCH_MAX_PAGE,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_RANKING,
  searchQueryOf,
  type SearchCandidate,
} from "./search";

const asOf = new Date("2026-12-22T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);

function candidate(id: number, overrides: Partial<SearchCandidate> = {}): SearchCandidate {
  return {
    id,
    author: `author${id}`,
    textRank: 0.5,
    likes: 0,
    humanRepliers: 0,
    engagedRepliers: 0,
    humanReplies: 0,
    oneLinerReplies: 0,
    seriesCount: 1,
    templateCount: 1,
    automatedAuthor: false,
    createdAt: hoursAgo(1),
    ...overrides,
  };
}

describe("searchQueryOf", () => {
  it("trims, collapses spaces and drops control characters", () => {
    expect(searchQueryOf("  hive \n\t blog\u0000 ")).toEqual({ status: "ok", text: "hive blog" });
    expect(searchQueryOf("a‮b")).toEqual({ status: "ok", text: "a b" });
  });

  it("is empty for missing, blank or non-string values and too short below two characters", () => {
    expect(searchQueryOf(undefined)).toEqual({ status: "empty" });
    expect(searchQueryOf("   ")).toEqual({ status: "empty" });
    expect(searchQueryOf(42)).toEqual({ status: "empty" });
    expect(searchQueryOf("a")).toEqual({ status: "too-short", text: "a" });
    expect(searchQueryOf(["café", "x"])).toEqual({ status: "ok", text: "café" });
  });

  it("cuts long queries by characters, not bytes", () => {
    const query = searchQueryOf("é".repeat(SEARCH_QUERY_MAX_LENGTH + 20));
    expect(query.status === "ok" && [...query.text].length).toBe(SEARCH_QUERY_MAX_LENGTH);
  });

  it("keeps markup as plain text (it is rendered as text, never as HTML)", () => {
    expect(searchQueryOf("<script>alert(1)</script>")).toEqual({ status: "ok", text: "<script>alert(1)</script>" });
  });
});

describe("tabs, sorts and pages from the URL", () => {
  it("falls back to the defaults for anything unknown", () => {
    expect(parseSearchType("people")).toBe("people");
    expect(parseSearchType("comments")).toBe("all");
    expect(parseSearchSort("newest")).toBe("newest");
    expect(parseSearchSort("payout")).toBe("relevant");
    expect(parseSearchPage("3")).toBe(3);
    expect(parseSearchPage("0")).toBe(1);
    expect(parseSearchPage(String(SEARCH_MAX_PAGE + 1))).toBe(1);
    expect(parseSearchPage("2abc")).toBe(1);
  });
});

describe("directJumpOf", () => {
  it("@name opens the profile when it is a valid account name", () => {
    expect(directJumpOf("@Erikah")).toEqual({ kind: "profile", path: "/@erikah", account: "erikah" });
    expect(directJumpOf("@ab")).toBeNull();
    expect(directJumpOf("erikah")).toBeNull();
  });

  it("#tag opens the topic, hive-NNN the community", () => {
    expect(directJumpOf("#Photography")).toEqual({ kind: "topic", path: "/t/photography", tag: "photography" });
    expect(directJumpOf("hive-194913")).toEqual({ kind: "community", path: "/c/hive-194913", name: "hive-194913" });
    expect(directJumpOf("#hive-194913")).toBeNull();
  });

  it("a Hive link from another front-end or from this site opens our page for it", () => {
    expect(directJumpOf("https://peakd.com/hive-194913/@erikah/almost-winter")).toEqual({ kind: "url", path: "/@erikah/almost-winter" });
    expect(directJumpOf("https://ecency.com/photography/@erikah/almost-winter")).toEqual({ kind: "url", path: "/@erikah/almost-winter" });
    expect(directJumpOf("https://www.hive.blog/@erikah")).toEqual({ kind: "url", path: "/@erikah" });
    expect(directJumpOf("https://hivebr.app/@erikah/almost-winter")).toEqual({ kind: "url", path: "/@erikah/almost-winter" });
  });

  it("other links and plain words are searched", () => {
    expect(directJumpOf("https://example.com/@erikah/almost-winter")).toBeNull();
    expect(directJumpOf("javascript:alert(1)")).toBeNull();
    expect(directJumpOf("winter photos")).toBeNull();
  });
});

describe("explainSearchScore", () => {
  it("multiplies relevance, Hot's quality and penalties, and a one-week freshness", () => {
    const fresh = explainSearchScore(candidate(1, { createdAt: asOf }), asOf);
    expect(fresh).toMatchObject({ relevance: 0.5, quality: 1, penalty: 1, freshness: 1, score: 0.5 });
    const week = explainSearchScore(candidate(1, { createdAt: hoursAgo(SEARCH_RANKING.halfLifeHours) }), asOf);
    expect(week.freshness).toBeCloseTo(0.5);
    const liked = explainSearchScore(candidate(1, { createdAt: asOf, likes: 3 }), asOf);
    expect(liked.quality).toBeCloseTo(1 + Math.log1p(9));
    const automated = explainSearchScore(candidate(1, { createdAt: asOf, automatedAuthor: true }), asOf);
    expect(automated.penalty).toBeLessThan(1);
  });
});

describe("orderSearchResults", () => {
  it("Relevant: a much better match beats a slightly newer one; engagement lifts an equal match", () => {
    const ids = orderSearchResults(
      [
        candidate(1, { textRank: 0.1, createdAt: hoursAgo(1) }),
        candidate(2, { textRank: 0.6, createdAt: hoursAgo(48) }),
        candidate(3, { textRank: 0.1, createdAt: hoursAgo(1), likes: 4, humanRepliers: 2, engagedRepliers: 2 }),
      ],
      "relevant",
      asOf,
    );
    expect(ids).toEqual([2, 3, 1]);
  });

  it("Relevant: one author cannot fill the page (the feed's per-author cap)", () => {
    const many = Array.from({ length: 6 }, (_, index) => candidate(index + 1, { author: "spammer", textRank: 0.9 }));
    const ids = orderSearchResults([...many, candidate(50, { textRank: 0.2 }), candidate(51, { textRank: 0.1 })], "relevant", asOf);
    expect(ids.slice(0, CAPS.perAuthor + 2)).toEqual([6, 5, 50, 51]);
    expect(ids).toHaveLength(8);
  });

  it("Newest: newest first, ignoring relevance", () => {
    const ids = orderSearchResults(
      [candidate(1, { createdAt: hoursAgo(5), textRank: 0.9 }), candidate(2, { createdAt: hoursAgo(1), textRank: 0.1 })],
      "newest",
      asOf,
    );
    expect(ids).toEqual([2, 1]);
  });
});

describe("pageOfList", () => {
  it("slices 1-based pages and says whether more follow", () => {
    const items = Array.from({ length: 45 }, (_, index) => index);
    expect(pageOfList(items, 1, 20)).toEqual({ items: items.slice(0, 20), hasNext: true });
    expect(pageOfList(items, 3, 20)).toEqual({ items: items.slice(40), hasNext: false });
    expect(pageOfList(items, 4, 20)).toEqual({ items: [], hasNext: false });
  });
});

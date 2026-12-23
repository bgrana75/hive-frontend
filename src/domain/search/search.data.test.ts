import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The search DAL against a recording database: the query shape (the text is always a bound
 * parameter, the public rules and the index expression are used), the ranking and paging over the
 * candidate rows, and the reuse of the other entities' reads. Raw SQL itself runs only against a
 * real database (the migration is not applied to the live one yet).
 */

const m = vi.hoisted(() => ({
  queries: [] as { sql: string; values: unknown[] }[],
  rows: [] as Record<string, unknown>[],
  getPostSummariesByIds: vi.fn(async (ids: readonly number[]) => ids.map((id) => ({ id }))),
  snapSummariesByIds: vi.fn(async (ids: readonly number[]) => ids.map((id) => ({ id }))),
  getCommunityDirectory: vi.fn(),
  findPeople: vi.fn(),
  findTopics: vi.fn(),
  hitRequesterRateLimit: vi.fn(async () => ({ allowed: true })),
}));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/db", async () => {
  const { Prisma } = await import("@/generated/prisma/client");
  return {
    getDb: () => ({
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const query = Prisma.sql(strings, ...values);
        m.queries.push({ sql: query.text, values: query.values });
        return m.rows;
      },
    }),
  };
});
vi.mock("@/domain/post/post.data", async () => {
  const { Prisma: P } = await import("@/generated/prisma/client");
  return {
    IS_PUBLIC_POST: P.sql`<IS_PUBLIC_POST>`,
    POSTS_WITH_COMMUNITY: P.sql`content c LEFT JOIN community m ON m.name = c.community`,
    POSTS_CACHE_TAG: "posts",
    scopeFilter: (scope: { kind: string; name?: string }) => (scope.kind === "community" ? P.sql`AND c.community = ${scope.name}` : P.empty),
    getPostSummariesByIds: m.getPostSummariesByIds,
  };
});
vi.mock("@/domain/snap/snap.data", async () => {
  const { Prisma: P } = await import("@/generated/prisma/client");
  return { IS_PUBLIC_SNAP: P.sql`<IS_PUBLIC_SNAP>`, SNAPS_CACHE_TAG: "snaps", snapSummariesByIds: m.snapSummariesByIds };
});
vi.mock("@/domain/community/community.data", () => ({ getCommunityDirectory: m.getCommunityDirectory }));
vi.mock("@/domain/user/user-directory.data", () => ({ findPeople: m.findPeople }));
vi.mock("@/domain/post/topic-directory.data", () => ({ findTopics: m.findTopics }));
vi.mock("@/domain/rate-limit/requester.data", () => ({ hitRequesterRateLimit: m.hitRequesterRateLimit }));

import { SEARCH_CANDIDATE_LIMIT } from "./search";
import { allowSearch, getSearchSuggestions, searchCommunities, searchPeople, searchPosts, searchSnaps } from "./search.data";

const now = Date.now();
const row = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  author: `author${id}`,
  community: null,
  created_at: new Date(now - id * 3_600_000),
  human_repliers: 0,
  engaged_repliers: 0,
  human_replies: 0,
  one_liner_replies: 0,
  series_count: 1,
  template_count: 1,
  automated_author: false,
  likes: BigInt(0),
  text_rank: 0.1,
  ...overrides,
});

beforeEach(() => {
  m.queries.length = 0;
  m.rows = [];
  for (const mock of [m.getPostSummariesByIds, m.snapSummariesByIds, m.getCommunityDirectory, m.findPeople, m.findTopics, m.hitRequesterRateLimit]) mock.mockClear();
});

describe("searchPosts", () => {
  it("sends the text only as a bound parameter, through search_fold and websearch_to_tsquery, under the public-post rule", async () => {
    const text = "'; DROP TABLE content; -- café";
    await searchPosts(text, "relevant", 1);
    const [query] = m.queries;
    expect(query.sql).not.toContain("DROP TABLE");
    expect(query.values).toContain(text);
    expect(query.sql).toContain("<IS_PUBLIC_POST>");
    expect(query.sql).toMatch(/c\.search_vector @@ websearch_to_tsquery\('simple', search_fold\(\$\d+\)\)/);
    expect(query.sql).toMatch(/ts_rank_cd\(\$\d+::float4\[\], c\.search_vector/);
    expect(query.values).toContain(SEARCH_CANDIDATE_LIMIT);
  });

  it("narrows by a post scope (the extension point for searching inside a community)", async () => {
    await searchPosts("photos", "relevant", 1, { kind: "community", name: "hive-194913" });
    expect(m.queries[0].sql).toContain("AND c.community = $");
    expect(m.queries[0].values).toContain("hive-194913");
  });

  it("ranks the candidates (relevance × quality × freshness), then pages them, and maps them with the posts DAL", async () => {
    m.rows = [row(1, { text_rank: 0.05 }), row(2, { text_rank: 0.6 }), row(3, { text_rank: 0.05, likes: BigInt(5) })];
    const page = await searchPosts("hive", "relevant", 1, undefined, 2);
    expect(m.getPostSummariesByIds.mock.calls[0][0]).toEqual([2, 3]);
    expect(page).toMatchObject({ items: [{ id: 2 }, { id: 3 }], page: 1, hasNext: true });
    const newest = await searchPosts("hive", "newest", 1);
    expect(m.getPostSummariesByIds.mock.calls[1][0]).toEqual([1, 2, 3]);
    expect(newest.hasNext).toBe(false);
  });
});

describe("searchSnaps", () => {
  it("uses the public-snap rule and maps with the snaps DAL", async () => {
    m.rows = [row(7)];
    const page = await searchSnaps("splinterlands", "relevant", 1);
    expect(m.queries[0].sql).toContain("<IS_PUBLIC_SNAP>");
    expect(m.queries[0].sql).not.toContain("community m");
    expect(page.items).toEqual([{ id: 7 }]);
  });
});

describe("lists", () => {
  it("communities are the directory's own search (its query rule, page and size)", async () => {
    m.getCommunityDirectory.mockResolvedValue({ communities: [{ name: "hive-1" }], page: 2, hasNext: false });
    const page = await searchCommunities("  photo%  ", 2, 20);
    expect(m.getCommunityDirectory).toHaveBeenCalledWith("photo", 2, 20);
    expect(page).toMatchObject({ items: [{ name: "hive-1" }], page: 2, hasNext: false });
  });

  it("people are paged over findPeople's list", async () => {
    m.findPeople.mockResolvedValue(Array.from({ length: 25 }, (_, index) => ({ user: { name: `u${index}` } })));
    const page = await searchPeople("u", 2, 20);
    expect(page.items).toHaveLength(5);
    expect(page.hasNext).toBe(false);
  });
});

describe("getSearchSuggestions", () => {
  it("a failing source leaves its own group empty, never the others", async () => {
    m.getCommunityDirectory.mockRejectedValue(new Error("db down"));
    m.findPeople.mockResolvedValue([{ user: { name: "erikah" } }]);
    m.findTopics.mockResolvedValue([{ tag: "photography", url: "/t/photography", posts: 3 }]);
    expect(await getSearchSuggestions("eri")).toEqual({
      communities: [],
      people: [{ user: { name: "erikah" } }],
      topics: [{ tag: "photography", url: "/t/photography", posts: 3 }],
    });
  });
});

describe("allowSearch", () => {
  it("counts the request against the requester's bucket", async () => {
    expect(await allowSearch("search")).toBe(true);
    expect(m.hitRequesterRateLimit).toHaveBeenCalledWith("search");
    m.hitRequesterRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 } as never);
    expect(await allowSearch("searchSuggest")).toBe(false);
  });
});

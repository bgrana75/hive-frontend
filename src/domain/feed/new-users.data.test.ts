import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The New users DAL: one query narrowed by account age (the window's start), the automated-account
 * rule and the empty-shell guard, over the public-post rule; then the capped page, the cards by id,
 * each with its author's age in days.
 */

const m = vi.hoisted(() => ({
  sql: "",
  rows: [] as { id: number; author: string; created_at: Date; joined: Date }[],
  ids: [] as number[][],
}));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/db", () => ({
  getDb: () => ({
    $queryRaw: async (query: { strings: readonly string[]; values: unknown[] } | TemplateStringsArray, ...values: unknown[]) => {
      // Prisma.sql composes: flatten what the test can read.
      m.sql = JSON.stringify(query) + JSON.stringify(values);
      return m.rows;
    },
  }),
}));
vi.mock("@/domain/post/post.data", async () => {
  const { Prisma } = await import("@/generated/prisma/client");
  return {
    IS_PUBLIC_POST: Prisma.sql`IS_PUBLIC_POST`,
    NOT_CROSS_POST: Prisma.sql`NOT_CROSS_POST`,
    POSTS_WITH_COMMUNITY: Prisma.sql`content c LEFT JOIN community m ON m.name = c.community`,
    POSTS_CACHE_TAG: "posts",
    getPostSummariesByIds: async (ids: number[]) => {
      m.ids.push(ids);
      return ids.map((id) => ({ id }));
    },
  };
});

const { getNewUsersFeed, newUsersFilter } = await import("./new-users.data");

beforeEach(() => {
  m.ids = [];
  m.rows = [];
});

describe("newUsersFilter", () => {
  it("narrows by account creation, leaves out automated authors and empty shells", () => {
    const since = new Date("2026-11-23T10:00:00Z");
    const sql = newUsersFilter(since);
    expect(sql.sql).toContain("a.created_at >= ?");
    expect(sql.sql).toContain("automated_account");
    expect(sql.sql).toContain("cardinality(c.images) = 0");
    expect(sql.values).toEqual([since, 10]);
  });
});

describe("getNewUsersFeed", () => {
  it("reads the public posts of authors joined since the window's start, newest first, each with the author's age", async () => {
    const now = Date.now();
    m.rows = [
      { id: 1, author: "alice", created_at: new Date(now - 3_600_000), joined: new Date(now - 3 * 86_400_000 - 1000) },
      { id: 2, author: "bob", created_at: new Date(now - 60_000), joined: new Date(now - 20 * 86_400_000) },
    ];
    const page = await getNewUsersFeed("1m", null);
    expect(m.sql).toContain("IS_PUBLIC_POST");
    expect(m.sql).toContain("JOIN account_age a ON a.account = c.author");
    // The window's start travels as the one date in the query: about 28–31 days back for the month.
    const dates = [...m.sql.matchAll(/"(\d{4}-\d{2}-\d{2}T[\d:.]+Z)"/g)].map(([, iso]) => (now - Date.parse(iso)) / 86_400_000);
    expect(dates).toHaveLength(1);
    expect(dates[0]).toBeGreaterThan(27);
    expect(dates[0]).toBeLessThan(32);
    expect(m.ids).toEqual([[2, 1]]);
    expect(page.posts).toEqual([
      { id: 2, newAuthorDays: 20 },
      { id: 1, newAuthorDays: 3 },
    ]);
    expect(page.nextCursor).toBeNull();
  });

  it("is an empty page when no new account posted", async () => {
    const page = await getNewUsersFeed("6m", null);
    expect(page.posts).toEqual([]);
    expect(page.nextCursor).toBeNull();
  });
});

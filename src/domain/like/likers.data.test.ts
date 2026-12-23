import { beforeEach, describe, expect, it, vi } from "vitest";

/** The likers DAL: our like table by item, newest first, keyset paging; one row more than a page. */

const m = vi.hoisted(() => ({ queries: [] as { sql: string; values: unknown[] }[], rows: [] as { account: string; liked_at: Date }[] }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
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

const { getLikers } = await import("./likers.data");
const { LIKERS_PAGE_SIZE } = await import("./like");

const row = (i: number) => ({ account: `liker${String(i).padStart(3, "0")}`, liked_at: new Date(Date.UTC(2026, 11, 23, 10, 0, 59 - i)) });

beforeEach(() => {
  m.queries = [];
  m.rows = [];
});

describe("getLikers", () => {
  it("reads the item's likes newest first, a page and one more", async () => {
    m.rows = Array.from({ length: LIKERS_PAGE_SIZE + 1 }, (_, i) => row(i));
    const page = await getLikers("bob", "post", null);
    const [{ sql, values }] = m.queries;
    expect(sql).toContain('FROM "like"');
    expect(sql).toContain("WHERE author = $1 AND permlink = $2");
    expect(sql).toContain("ORDER BY liked_at DESC, account DESC");
    expect(sql).not.toContain("(liked_at, account) <");
    expect(values).toEqual(["bob", "post", LIKERS_PAGE_SIZE + 1]);
    expect(page.likers).toHaveLength(LIKERS_PAGE_SIZE);
    expect(page.likers[0]).toEqual({ liker: expect.objectContaining({ name: "liker000", profileUrl: "/@liker000" }), likedAt: "2026-12-23T10:00:59.000Z" });
    expect(page.next).toBe("2026-12-23T10:00:40.000Z~liker019");
  });

  it("continues after the cursor; the last page has none; a forged cursor reads nothing", async () => {
    m.rows = [row(20)];
    const page = await getLikers("bob", "post", "2026-12-23T10:00:40.000Z~liker019");
    expect(m.queries[0].sql).toContain("AND (liked_at, account) < ($3::timestamptz, $4)");
    expect(m.queries[0].values.slice(2, 4)).toEqual([new Date("2026-12-23T10:00:40.000Z"), "liker019"]);
    expect(page.next).toBeNull();
    expect(await getLikers("bob", "post", "1;DROP~x")).toEqual({ likers: [], next: null });
    expect(m.queries).toHaveLength(1);
  });
});

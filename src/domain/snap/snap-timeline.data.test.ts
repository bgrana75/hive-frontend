import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Snaps timeline's two public variants: by default automated accounts' snaps are left out in
 * SQL (as before); a viewer who turned the filter off gets the same query without that one part.
 * Neither reads the session: the cached function's arguments (its cache key) are the cursor, the
 * filter and that one boolean, never who asks.
 */

const m = vi.hoisted(() => ({ queries: [] as string[] }));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/domain/session/session.data", () => ({
  getSession: () => {
    throw new Error("the public timeline must not read the session");
  },
}));
vi.mock("@/domain/content/content-render", () => ({ getContentRenderer: async () => (body: string) => body }));
vi.mock("@/server/db", async () => {
  const { Prisma } = await import("@/generated/prisma/client");
  return {
    getDb: () => ({
      // Called as a tagged template: rebuild the query to read its SQL.
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        m.queries.push(Prisma.sql(strings, ...values).sql);
        return [];
      },
    }),
  };
});

const { getSnapTimeline, publicSnapRule, IS_PUBLIC_SNAP } = await import("./snap.data");
const { loadMoreSnaps } = await import("./snap.actions");

beforeEach(() => {
  m.queries = [];
});

describe("the snaps timeline and automated accounts", () => {
  it("leaves automated accounts out by default, and only that part goes when the viewer shows them", async () => {
    expect(IS_PUBLIC_SNAP.sql).toBe(publicSnapRule(true).sql);
    expect(publicSnapRule(true).sql).toContain("automated_account");
    expect(publicSnapRule(false).sql).not.toContain("automated_account");
    // Auto threads stay out either way.
    expect(publicSnapRule(false).sql).toContain("starts_with(c.parent_permlink, t.prefix)");

    await getSnapTimeline(null);
    await getSnapTimeline(null, undefined, false);
    expect(m.queries[0]).toContain("automated_account");
    expect(m.queries[1]).not.toContain("automated_account");
  });

  it("Load more and the first page of the other variant are public: no session, same pages", async () => {
    expect(await loadMoreSnaps(null, {}, false)).toMatchObject({ success: true, data: { snaps: [], nextCursor: null } });
    expect(m.queries.at(-1)).not.toContain("automated_account");
    expect(await loadMoreSnaps(null, {})).toMatchObject({ success: true });
    expect(m.queries.at(-1)).toContain("automated_account");
    expect(await loadMoreSnaps(null, {}, "no" as unknown as boolean)).toEqual({ success: false, error: "invalid-input" });
  });
});

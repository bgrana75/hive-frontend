import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

import { decodeRecentlySeenCursor, RECENTLY_SEEN } from "./recently-seen";

/**
 * The Recently seen DAL: the session's account only, nothing while personalisation is off, the
 * cards by id (the feeds' public rule applies there), and a cursor that keeps the list's clock.
 */

const m = vi.hoisted(() => ({
  session: null as unknown,
  personalise: true,
  rows: [] as { id: number | null; author: string; permlink: string; shown_at: Date }[],
  queries: [] as { sql: string; values: unknown[] }[],
  summaries: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("./reading.data", () => ({ getPersonalise: async () => m.personalise }));
vi.mock("@/domain/post/post.data", () => ({
  getPostSummariesByIds: async (ids: number[]) => {
    m.summaries(ids);
    return ids.map((id) => ({ id }));
  },
}));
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

const { getRecentlySeenPage } = await import("./recently-seen.data");

const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);

beforeEach(() => {
  m.session = testSession("me");
  m.personalise = true;
  m.rows = [];
  m.queries = [];
  m.summaries.mockReset();
});

describe("getRecentlySeenPage", () => {
  it("is not-logged-in without a session, and reads nothing", async () => {
    m.session = null;
    expect(await getRecentlySeenPage(null)).toEqual({ status: "not-logged-in" });
    expect(m.queries).toHaveLength(0);
  });

  it("is off while personalisation is off, and reads no history", async () => {
    m.personalise = false;
    expect(await getRecentlySeenPage(null)).toEqual({ status: "off" });
    expect(m.queries).toHaveLength(0);
  });

  it("lists the account's impressions newest first as cards by id (a post no longer mirrored left out), with a cursor only when there is more", async () => {
    m.rows = [
      { id: 9, author: "bob", permlink: "b", shown_at: at(1) },
      { id: null, author: "gone", permlink: "g", shown_at: at(3) },
      { id: 4, author: "amy", permlink: "a", shown_at: at(5) },
    ];
    const result = await getRecentlySeenPage(null);
    expect(result.status === "ok" && result.page.nextCursor).toBeNull();
    expect(m.summaries).toHaveBeenCalledWith([9, 4]);
    expect(m.queries[0].values).toContain("me");
    expect(m.queries[0].sql).toContain("e.kind = 'impression'");
  });

  it("pages by (last sighting, id) and keeps the first page's clock", async () => {
    m.rows = Array.from({ length: RECENTLY_SEEN.pageSize + 1 }, (_, index) => ({ id: 100 - index, author: `a${index}`, permlink: `p${index}`, shown_at: at(index) }));
    const first = await getRecentlySeenPage(null);
    if (first.status !== "ok") throw new Error("expected a page");
    expect(m.summaries.mock.calls[0][0]).toHaveLength(RECENTLY_SEEN.pageSize);
    const cursor = decodeRecentlySeenCursor(first.page.nextCursor);
    expect(cursor?.author).toBe(`a${RECENTLY_SEEN.pageSize - 1}`);
    expect(cursor?.asOf).toBe(first.page.asOf);
    m.rows = [];
    const second = await getRecentlySeenPage(first.page.nextCursor);
    expect(second.status === "ok" && second.page.asOf).toBe(first.page.asOf);
    expect(m.queries[1].sql).toContain("HAVING (max(e.created_at), e.author, e.permlink) <");
  });
});

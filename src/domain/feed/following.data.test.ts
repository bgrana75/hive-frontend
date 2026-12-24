import { beforeEach, describe, expect, it, vi } from "vitest";

import { encodeCursor, POST_PAGE_SIZE } from "@/domain/post/post";
import { testSession } from "@/test/app-providers";
import { FOLLOWING_MAX_ACCOUNTS, FOLLOWING_MAX_LIST_MUTED } from "./following";

/**
 * The Following feed DAL: the session's account only; one HafSQL read (follows and mutes) cached
 * per account; the entries feed (the authors' posts and the posts they reblogged, each post once at
 * its earliest entry) with New's cursor and page size; no
 * query at all for someone who follows nobody; a HafSQL failure is thrown to the page's boundary.
 */

const m = vi.hoisted(() => ({
  session: null as unknown,
  graph: [] as { name: string; rel: "follow" | "mute" | "list" }[],
  pending: [] as { kind: string; target: string; value: number }[],
  pendingFails: false,
  hafsql: vi.fn(),
  rpc: vi.fn(),
  rows: [] as unknown[],
  queries: [] as { sql: string; values: unknown[] }[],
  tags: [] as string[],
  revalidated: [] as unknown[][],
}));

vi.mock("next/cache", () => ({
  cacheLife: () => undefined,
  cacheTag: (...tags: string[]) => m.tags.push(...tags),
  revalidateTag: (...args: unknown[]) => m.revalidated.push(args),
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/viewer/viewer.data", () => ({
  pendingActions: async () => {
    if (m.pendingFails) throw new Error("db");
    return m.pending;
  },
}));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.hafsql));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call: m.rpc } }));
vi.mock("@/server/db", async () => {
  const { Prisma: P } = await import("@/generated/prisma/client");
  return {
    getDb: () => ({
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const query = P.sql(strings, ...values);
        m.queries.push({ sql: query.text, values: query.values });
        return m.rows;
      },
    }),
  };
});

const { getFollowingFeed, invalidateFollowedAccounts } = await import("./following.data");
const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");

/** condenser_api.get_following over a sorted list: pages of `limit` from `start` (included), as a node does. */
function chainFollows(lists: { blog: string[]; ignore: string[] }) {
  m.rpc.mockImplementation(async (method: string, params: unknown) => {
    // No followed mute lists.
    if (method === "bridge.get_follow_list") return [];
    const [, start, what, limit] = params as [string, string, "blog" | "ignore", number];
    const names = [...lists[what]].sort();
    const from = start === "" ? 0 : names.indexOf(start);
    return names.slice(from, from + limit).map((following) => ({ following }));
  });
}

const created = new Date("2026-12-21T10:00:00Z");
const row = (id: number, author: string) => ({
  id,
  author,
  permlink: `p${id}`,
  title: `Post ${id}`,
  excerpt: "text",
  body: null,
  image: null,
  community: null,
  community_title: null,
  topic: "life",
  created_at: new Date(created.getTime() - id * 60_000),
  feed_at: new Date(created.getTime() - id * 60_000),
  reply_count: 0,
  like_count: 0,
  pending_payout_hbd: BigInt(0),
  payout_hbd: BigInt(0),
});

beforeEach(() => {
  m.session = testSession("alice");
  m.graph = [
    { name: "bob", rel: "follow" },
    { name: "carol", rel: "follow" },
    { name: "carol", rel: "mute" },
  ];
  m.pending = [];
  m.pendingFails = false;
  m.rows = [];
  m.queries = [];
  m.tags = [];
  m.revalidated = [];
  m.rpc.mockReset();
  m.hafsql.mockReset();
  m.hafsql.mockImplementation(async () => m.graph);
});

describe("getFollowingFeed", () => {
  it("is not-logged-in without a session, and reads nothing", async () => {
    m.session = null;
    expect(await getFollowingFeed(null)).toEqual({ status: "not-logged-in" });
    expect(m.hafsql).not.toHaveBeenCalled();
    expect(m.queries).toHaveLength(0);
  });

  it("reads the session's follows and mutes in one bounded HafSQL query, cached under the account's tag", async () => {
    await getFollowingFeed(null);
    expect(m.hafsql).toHaveBeenCalledTimes(1);
    const [sql, params] = m.hafsql.mock.calls[0];
    expect(sql).toContain("hafsql.follows WHERE follower_name = $1");
    expect(sql).toContain("hafsql.mutes WHERE muter_name = $1");
    // The mute lists the user follows, by hivemind's unique indexes (muted_accounts_by_id_view's second half).
    expect(sql).toContain("hivemind_app.follow_muted fm");
    expect(sql).toContain("JOIN hivemind_app.muted m ON m.follower = fm.following");
    expect(params).toEqual(["alice", FOLLOWING_MAX_ACCOUNTS, FOLLOWING_MAX_LIST_MUTED]);
    expect(m.tags).toEqual(["following:alice"]);
  });

  it("queries public root posts by the followed authors (mutes removed, pending follows added), newest first", async () => {
    m.pending = [{ kind: "follow", target: "dave", value: 1 }];
    m.rows = [row(1, "bob"), row(2, "dave")];
    const result = await getFollowingFeed(null);
    expect(result).toMatchObject({ status: "ok", followingCount: 2, page: { nextCursor: null } });
    expect(result.status === "ok" && result.page.posts.map(({ author }) => author.name)).toEqual(["bob", "dave"]);

    const [{ sql, values }] = m.queries;
    // The public-post rule, exactly as the home feed applies it.
    expect(sql).toContain("c.kind = 'POST'");
    expect(sql).toContain("NOT c.deleted");
    expect(sql).toContain("m.is_nsfw IS NOT TRUE");
    expect(sql).toContain("c.moderation IS NULL OR c.moderation &");
    expect(sql).toMatch(/c\.author = ANY\(\$\d+::text\[\]\)/);
    expect(sql).toContain("ORDER BY f.at DESC, f.id DESC");
    expect(values).toContainEqual(["bob", "dave"]);
    expect(values).toContain(POST_PAGE_SIZE + 1);
    // Unranked: no Hot ranking inputs, no automated-account penalty.
    expect(sql).not.toContain("automated_account");
  });

  it("adds the posts the followed accounts reblogged, once each, without the viewer's or muted authors' posts", async () => {
    m.graph.push({ name: "spammer", rel: "list" });
    m.rows = [
      { ...row(1, "erin"), authored: false, rebloggers: ["bob", "dave"] },
      { ...row(2, "bob"), authored: true, rebloggers: ["dave"] },
      { ...row(3, "frank"), authored: false, rebloggers: ["bob"] },
    ];
    const result = await getFollowingFeed(null);
    if (result.status !== "ok") throw new Error("expected a page");
    const posts = result.page.posts;
    // Reblogged by the first of the followed rebloggers, "and n others"; none on a followed author's own post.
    expect(posts[0].rebloggedBy).toMatchObject({ by: { name: "bob" }, others: 1 });
    expect(posts[1].rebloggedBy).toBeUndefined();
    expect(posts[2].rebloggedBy).toMatchObject({ by: { name: "bob" }, others: 0 });

    const [{ sql, values }] = m.queries;
    // Both entry kinds, grouped per post at the earliest entry, newest first.
    expect(sql).toContain("FROM reblog r JOIN content c");
    expect(sql).toContain("UNION ALL");
    expect(sql).toContain("min(at) AS at");
    expect(sql).toContain("GROUP BY id");
    expect(sql).toMatch(/r\.account = ANY\(\$\d+::text\[\]\)/);
    // Reblogged posts by muted accounts, list-muted accounts and the viewer are left out.
    expect(sql).toMatch(/NOT \(c\.author = ANY\(\$\d+::text\[\]\)\)/);
    expect(values).toContainEqual(["alice", "carol", "spammer"]);
  });

  it("never takes reblogs from a followed account that a followed mute list mutes", async () => {
    m.graph = [
      { name: "bob", rel: "follow" },
      { name: "phisher", rel: "follow" },
      { name: "phisher", rel: "list" },
    ];
    m.rows = [{ ...row(1, "erin"), authored: false, rebloggers: ["bob"] }];
    await getFollowingFeed(null);
    const [{ sql, values }] = m.queries;
    expect(sql).toMatch(/r\.account = ANY\(\$\d+::text\[\]\)/);
    // The rebloggers are the followed authors after mutes: phisher is in neither list of accounts it may enter by.
    expect(values).toContainEqual(["bob"]);
    expect(values).toContainEqual(["alice", "phisher"]);
  });

  it("leaves out accounts muted by a mute list the user follows, even ones they follow", async () => {
    m.graph = [
      { name: "bob", rel: "follow" },
      { name: "phisher", rel: "follow" },
      { name: "phisher", rel: "list" },
      { name: "spammer", rel: "list" },
    ];
    m.rows = [row(1, "bob")];
    expect(await getFollowingFeed(null)).toMatchObject({ status: "ok", followingCount: 1 });
    expect(m.queries[0].values).toContainEqual(["bob"]);
  });

  it("pages with New's keyset cursor", async () => {
    m.rows = Array.from({ length: POST_PAGE_SIZE + 1 }, (_, index) => row(index + 1, "bob"));
    const first = await getFollowingFeed(null);
    if (first.status !== "ok") throw new Error("expected a page");
    expect(first.page.posts).toHaveLength(POST_PAGE_SIZE);
    expect(first.page.nextCursor).not.toBeNull();
    expect(m.queries[0].sql).not.toContain("(f.at, f.id) <");

    m.rows = [];
    await getFollowingFeed(first.page.nextCursor);
    const second = m.queries[1];
    expect(second.sql).toContain("(f.at, f.id) <");
    const last = first.page.posts.at(-1);
    expect(second.values).toContain(last?.id);
  });

  it("ignores a malformed cursor or a Hot cursor (first page)", async () => {
    await getFollowingFeed("not-a-cursor");
    await getFollowingFeed(encodeCursor({ sort: "hot", asOf: created.toISOString(), score: 1, id: 3 }));
    for (const { sql } of m.queries) expect(sql).not.toContain("(f.at, f.id) <");
  });

  it("asks our database nothing for someone who follows nobody (or only people they mute)", async () => {
    m.graph = [{ name: "zed", rel: "mute" }];
    const result = await getFollowingFeed(null);
    expect(result).toMatchObject({ status: "ok", followingCount: 0, page: { posts: [], nextCursor: null } });
    expect(m.queries).toHaveLength(0);
  });

  it("throws when HafSQL cannot give the follow list (the page shows its degraded state)", async () => {
    m.hafsql.mockRejectedValue(new Error("HafSQL is unavailable"));
    await expect(getFollowingFeed(null)).rejects.toThrow("unavailable");
  });

  it("HafSQL down: the follow list and mutes from a Hive API node, the same feed", async () => {
    m.hafsql.mockRejectedValue(new HafsqlUnavailableError());
    chainFollows({ blog: ["bob", "carol"], ignore: ["carol"] });
    m.rows = [row(1, "bob")];
    const result = await getFollowingFeed(null);
    expect(result).toMatchObject({ status: "ok", followingCount: 1 });
    expect(result).not.toHaveProperty("degraded");
    expect(m.queries[0].values).toContainEqual(["bob"]);
  });

  it("HafSQL down: the followed mute lists from bridge.get_follow_list, applied the same way", async () => {
    m.hafsql.mockRejectedValue(new HafsqlUnavailableError());
    const followed = { blog: ["bob", "phisher"], ignore: [] as string[] };
    m.rpc.mockImplementation(async (method: string, params: unknown) => {
      if (method === "bridge.get_follow_list") {
        const { observer, follow_type: type } = params as { observer: string; follow_type: string };
        if (type === "follow_muted") return [{ name: "hive.blog" }];
        return observer === "hive.blog" ? [{ name: "phisher" }] : [];
      }
      const [, start, what, limit] = params as [string, string, "blog" | "ignore", number];
      const names = [...followed[what]].sort();
      const from = start === "" ? 0 : names.indexOf(start);
      return names.slice(from, from + limit).map((following) => ({ following }));
    });
    m.rows = [row(1, "bob")];
    const result = await getFollowingFeed(null);
    expect(result).toMatchObject({ status: "ok", followingCount: 1 });
    expect(result).not.toHaveProperty("degraded");
  });

  it("HafSQL down and a mute list the node cannot give: the feed still shows, degraded", async () => {
    m.hafsql.mockRejectedValue(new HafsqlUnavailableError());
    chainFollows({ blog: ["bob"], ignore: [] });
    const follows = m.rpc.getMockImplementation()!;
    m.rpc.mockImplementation(async (method: string, params: unknown) => {
      if (method === "bridge.get_follow_list") throw new Error("no node answered");
      return follows(method, params);
    });
    m.rows = [row(1, "bob")];
    expect(await getFollowingFeed(null)).toMatchObject({ status: "ok", followingCount: 1, degraded: true });
  });

  it("HafSQL down and a list longer than the fallback reads: the first 5,000 follows, degraded", async () => {
    m.hafsql.mockRejectedValue(new HafsqlUnavailableError());
    const many = Array.from({ length: 6_000 }, (_, i) => `user${String(i).padStart(5, "0")}`);
    chainFollows({ blog: many, ignore: [] });
    m.rows = [row(1, "user00001")];
    const result = await getFollowingFeed(null);
    expect(result).toMatchObject({ status: "ok", followingCount: 4_996, degraded: true });
    // Pages overlap by one name (start is included), so 5 pages of 1,000 give 4,996 distinct names;
    // plus one mute page and the (empty) list of followed mute lists.
    expect(m.rpc).toHaveBeenCalledTimes(5 + 1 + 1);
  });

  it("HafSQL and the Hive API both down: throws (the page shows its error state)", async () => {
    m.hafsql.mockRejectedValue(new HafsqlUnavailableError());
    m.rpc.mockRejectedValue(new Error("no node answered"));
    await expect(getFollowingFeed(null)).rejects.toBeInstanceOf(HafsqlUnavailableError);
  });

  it("keeps working when pending actions cannot be read", async () => {
    m.pendingFails = true;
    m.rows = [row(1, "bob")];
    expect(await getFollowingFeed(null)).toMatchObject({ status: "ok", followingCount: 1 });
  });
});

describe("invalidateFollowedAccounts", () => {
  it("marks only that account's follow list stale", () => {
    invalidateFollowedAccounts("alice");
    expect(m.revalidated).toEqual([["following:alice", "max"]]);
  });
});

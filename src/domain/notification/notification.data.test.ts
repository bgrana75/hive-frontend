import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

import { NOTIFICATION_PAGE_SIZE } from "./notification";

/**
 * The notifications DAL: reads only the sources a filter needs, maps hivemind and wallet rows, drops
 * deleted and moderated content, mutes and (per kind) bots, degrades to likes and a notice when
 * HafSQL fails, throws only when every source failed, and keeps the read marker moving forward.
 */

const m = vi.hoisted(() => ({
  session: null as unknown,
  social: [] as unknown[],
  wallet: [] as unknown[],
  socialFails: false,
  walletFails: false,
  likes: [] as unknown[],
  likesFail: false,
  state: null as unknown,
  muted: [] as string[],
  listMuted: [] as string[],
  automated: [] as string[],
  hafsqlCalls: [] as { sql: string; params: unknown[] }[],
  executed: [] as { sql: string; values: unknown[] }[],
  tags: [] as string[],
}));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: (...tags: string[]) => m.tags.push(...tags) }));
// The share price, as integer units: 2,000 VESTS per HIVE.
vi.mock("@/domain/wallet/wallet.data", () => ({ getVestingRatio: async () => ({ fundUnits: "1000", sharesUnits: "2000000000" }) }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/feed/following.data", () => ({ readFollowGraph: async () => ({ following: [], muted: m.muted, listMuted: m.listMuted }) }));
vi.mock("@/domain/comment/comment.data", () => ({ automatedAccounts: async (names: string[]) => new Set(names.filter((name) => m.automated.includes(name))) }));
vi.mock("@/server/hafsql", () => ({
  hafsql: {
    query: async (sql: string, params: unknown[]) => {
      m.hafsqlCalls.push({ sql, params });
      if (sql.includes("hive_notification_cache")) {
        if (m.socialFails) throw new Error("hafsql down");
        return m.social;
      }
      if (m.walletFails) throw new Error("hafsql down");
      return m.wallet;
    },
  },
}));
vi.mock("@/server/db", async () => {
  const { Prisma: P } = await import("@/generated/prisma/client");
  return {
    getDb: () => ({
      $queryRaw: async () => {
        if (m.likesFail) throw new Error("db down");
        return m.likes;
      },
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const query = P.sql(strings, ...values);
        m.executed.push({ sql: query.text, values: query.values });
        return 1;
      },
      notificationState: { findUnique: async () => m.state, upsert: async () => undefined },
    }),
  };
});

const { getNotificationPage, getUnreadNotificationCount, markRead } = await import("./notification.data");

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 12, minute));

const socialRow = (id: number, type: number, actor: string, minute: number, extra: Record<string, unknown> = {}) => ({
  id: String(id),
  type_id: type,
  created_at: at(minute),
  payload: "",
  actor,
  is_grayed: false,
  listed: false,
  post_author: null,
  post_permlink: null,
  post_depth: null,
  post_deleted: null,
  is_muted: null,
  muted_reasons: null,
  is_hidden: null,
  role_id: null,
  post_parent_author: null,
  post_title: null,
  post_body: null,
  target_author: "alice",
  target_permlink: "my-post",
  target_depth: 0,
  target_parent_author: "",
  target_title: "My post",
  target_body: "body",
  ...extra,
});

const reply = (id: number, actor: string, minute: number, extra: Record<string, unknown> = {}) =>
  socialRow(id, 12, actor, minute, {
    post_author: actor,
    post_permlink: `re-${id}`,
    post_depth: 1,
    post_deleted: 0,
    is_muted: false,
    muted_reasons: 0,
    is_hidden: false,
    post_parent_author: "alice",
    post_body: "Great **post**!",
    ...extra,
  });

beforeEach(() => {
  m.session = testSession("alice");
  m.social = [];
  m.wallet = [];
  m.likes = [];
  m.socialFails = m.walletFails = m.likesFail = false;
  m.state = null;
  m.muted = [];
  m.listMuted = [];
  m.automated = [];
  m.hafsqlCalls = [];
  m.executed = [];
  m.tags = [];
});

describe("getNotificationPage", () => {
  it("is for logged-in users only", async () => {
    m.session = null;
    expect(await getNotificationPage("all", null)).toEqual({ status: "not-logged-in" });
    expect(m.hafsqlCalls).toHaveLength(0);
  });

  it("maps replies, votes and wallet events, newest first, cached per account", async () => {
    m.social = [reply(3, "bob", 50), socialRow(2, 17, "carol", 40, { payload: "($0.19)" })];
    m.wallet = [
      { kind: "transfer", id: "9", actor: "dave", amount: "1.5", symbol: "HBD", memo: "#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c", created_at: at(45) },
      { kind: "delegation", id: "8", actor: "erin", amount: "2000000", symbol: "VESTS", memo: null, created_at: at(30) },
    ];
    const result = await getNotificationPage("all", null);
    if (result.status !== "ok") throw new Error("expected a page");
    const { items, unavailable, nextCursor } = result.page;
    // Votes are off in All by default: the vote row is read (the query asked only for enabled types) but not shown.
    expect(m.hafsqlCalls[0].params[1]).toEqual([12, 13, 14, 15, 16]);
    expect(items.map(({ kind }) => kind)).toEqual(["reply", "transfer", "delegation"]);
    expect(items[0]).toMatchObject({ url: "/@bob/re-3", excerpt: "Great post!", target: { kind: "post", excerpt: "My post" }, sourceKind: "comment" });
    expect(items[1]).toMatchObject({ amount: { kind: "asset", amount: { units: "1500", symbol: "HBD" } }, memo: null, memoEncrypted: true, url: "/@alice/wallet?history=transfers" });
    // 2,000,000 VESTS at 2,000 VESTS per HIVE, exactly (no float on the way).
    expect(items[2]).toMatchObject({ kind: "delegation", amount: { kind: "asset", amount: { units: "1000000", symbol: "HP" } }, url: "/@alice/wallet?history=delegations" });
    expect(unavailable).toEqual([]);
    expect(nextCursor).toBeNull();
    expect(m.tags).toContain("notifications:alice");
  });

  it("reads only the source a tab needs, and sums a post's votes on the Votes tab", async () => {
    m.social = [socialRow(2, 17, "carol", 40, { payload: "($0.19)" }), socialRow(1, 17, "dave", 30, { payload: "($0.06)" })];
    const result = await getNotificationPage("votes", null);
    if (result.status !== "ok") throw new Error("expected a page");
    expect(m.hafsqlCalls).toHaveLength(1);
    expect(m.hafsqlCalls[0].params[1]).toEqual([17]);
    expect(result.page.items).toHaveLength(1);
    expect(result.page.items[0]).toMatchObject({ kind: "vote", actorCount: 2, amount: { kind: "payout", milliHbd: 250 } });
  });

  it("drops deleted and moderated replies, muted accounts and replying bots, but keeps a bot's transfer", async () => {
    m.social = [
      reply(5, "bob", 50, { post_deleted: 1 }),
      reply(4, "grey", 49, { is_grayed: true }),
      reply(3, "spam", 48, { is_muted: true, muted_reasons: 1 }),
      reply(2, "troll", 47),
      reply(1, "bot", 46),
    ];
    m.wallet = [{ kind: "transfer", id: "9", actor: "bot", amount: "1", symbol: "HIVE", memo: "hi", created_at: at(45) }];
    m.muted = ["troll"];
    m.automated = ["bot"];
    const result = await getNotificationPage("all", null);
    if (result.status !== "ok") throw new Error("expected a page");
    expect(result.page.items.map(({ kind, actors }) => [kind, actors[0].name])).toEqual([["transfer", "bot"]]);
  });

  it("drops events by accounts a followed mute list mutes, in the list and the badge alike", async () => {
    m.state = { lastReadAt: at(40), settings: {} };
    m.social = [reply(2, "phisher", 50), reply(1, "bob", 49)];
    m.listMuted = ["phisher"];
    const result = await getNotificationPage("all", null);
    if (result.status !== "ok") throw new Error("expected a page");
    expect(result.page.items.map(({ actors }) => actors[0].name)).toEqual(["bob"]);
    expect(await getUnreadNotificationCount("alice")).toBe(1);
  });

  it("shows likes and a notice when HafSQL is down", async () => {
    m.socialFails = m.walletFails = true;
    m.likes = [{ account: "bob", author: "alice", permlink: "my-post", liked_at: at(10), kind: "POST", title: "My post", excerpt: "x" }];
    const result = await getNotificationPage("all", null);
    if (result.status !== "ok") throw new Error("expected a page");
    expect(result.page.unavailable.sort()).toEqual(["social", "wallet"]);
    expect(result.page.items).toHaveLength(1);
    expect(result.page.items[0]).toMatchObject({ kind: "like", url: "/@alice/my-post", target: { kind: "post", excerpt: "My post" } });
  });

  it("throws when every source the tab needs failed (the page's error state)", async () => {
    m.socialFails = true;
    await expect(getNotificationPage("replies", null)).rejects.toThrow();
  });

  it("passes the cursor to every source and continues when a source has more", async () => {
    m.social = Array.from({ length: NOTIFICATION_PAGE_SIZE + 1 }, (_, i) => socialRow(100 - i, 15, `f${i}`, 59 - i));
    const result = await getNotificationPage("follows", at(60).toISOString());
    if (result.status !== "ok") throw new Error("expected a page");
    expect(m.hafsqlCalls[0].params[3]).toBe(at(60).toISOString());
    // A full page (30 rows) and the extra row: the page ends at the 30th, the extra one comes next.
    expect(result.page.items).toHaveLength(NOTIFICATION_PAGE_SIZE);
    expect(result.page.nextCursor).toBe(at(60 - NOTIFICATION_PAGE_SIZE).toISOString());
  });

  it("uses the stored read marker and settings, and survives a missing state table", async () => {
    m.state = { lastReadAt: at(45), settings: { vote: true } };
    m.social = [reply(3, "bob", 50), socialRow(2, 17, "carol", 40, { payload: "($0.19)" })];
    expect(await getUnreadNotificationCount("alice")).toBe(1);
    expect(m.hafsqlCalls[0].params[1]).toEqual([12, 13, 14, 15, 16, 17]);
    // No row: never read, default settings (votes off), so only the reply counts.
    m.state = null;
    expect(await getUnreadNotificationCount("alice")).toBe(1);
  });
});

describe("markRead", () => {
  it("only moves the marker forward and never past now", async () => {
    await markRead("alice", "2999-01-01T00:00:00.000Z");
    const [{ sql, values }] = m.executed;
    expect(sql).toContain("GREATEST");
    expect((values[1] as Date).getTime()).toBeLessThanOrEqual(Date.now());
  });
});

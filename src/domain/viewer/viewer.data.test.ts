import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/**
 * The viewer-state DAL: one HafSQL query per part asked for (never one per item), the session's
 * account only, each part degrading on its own, pending actions on top.
 */

const m = vi.hoisted(() => ({
  session: null as unknown,
  limited: false,
  query: vi.fn(),
  pending: [] as { kind: string; target: string; value: number }[],
  summaries: vi.fn(async (names: readonly string[]) => names.map((name) => ({ name }))),
  unread: vi.fn(async (account: string) => (account === "alice" ? 3 : 0)),
  chainSubscriptions: vi.fn(async (): Promise<{ community: string; role: string | null }[]> => []),
  chainGraph: vi.fn(async (): Promise<{ following: string[]; muted: string[]; degraded?: true }> => ({ following: [], muted: [] })),
  rpc: vi.fn(),
  preferences: vi.fn(async (account: string) => ({ hideAutomated: account !== "alice", locale: null })),
  graph: vi.fn(async (): Promise<{ following: string[]; muted: string[]; listMuted?: string[]; degraded?: true }> => ({
    following: [],
    muted: ["troll"],
    listMuted: ["phisher"],
  })),
}));

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: !m.limited }) }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/db", () => ({ getDb: () => ({ pendingAction: { findMany: async () => m.pending } }) }));
vi.mock("@/domain/community/community.data", () => ({
  getCommunitySummaries: m.summaries,
  // The shared subscriptions read, over the mocked HafSQL query.
  readSubscriptions: async (account: string, limit: number) => ({
    value: ((await m.query("community_subs", [account, limit])) as { community_name: string }[]).map(({ community_name: community }) => ({
      community,
      role: null,
    })),
    source: "primary",
  }),
  readChainSubscriptions: m.chainSubscriptions,
}));
vi.mock("@/domain/notification/notification.data", () => ({ getUnreadNotificationCount: m.unread }));
vi.mock("@/domain/content/content-preference.data", () => ({ getContentPreferences: m.preferences }));
vi.mock("@/domain/feed/following.data", () => ({ readChainFollowGraph: m.chainGraph, readFollowGraph: m.graph }));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call: m.rpc } }));

const { getViewerCommunities, getViewerState } = await import("./viewer.data");
const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");

/** account_history_api.get_account_history: `count` vote operations, the oldest `oldestDaysAgo` days back, alice's votes on bob/p1. */
function voteHistory(count: number, oldestDaysAgo: number) {
  const time = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 19);
  const filler = Array.from({ length: count - 3 }, (_, i) => [i, { timestamp: time(oldestDaysAgo), op: { type: "vote_operation", value: { voter: "carol", author: "x", permlink: `y${i}`, weight: 100 } } }]);
  m.rpc.mockImplementation(async (_method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) =>
    schema.parse({
      history: [
        ...filler,
        [count - 3, { timestamp: time(1), op: { type: "vote_operation", value: { voter: "alice", author: "bob", permlink: "p1", weight: 5000 } } }],
        [count - 2, { timestamp: time(1), op: { type: "effective_comment_vote_operation", value: { voter: "alice", author: "bob", permlink: "p1", rshares: 123 } } }],
        [count - 1, { timestamp: time(0.5), op: { type: "vote_operation", value: { voter: "bob", author: "alice", permlink: "mine", weight: 10000 } } }],
      ],
    }),
  );
}

const request = {
  votes: [
    { author: "bob", permlink: "p2" },
    { author: "bob", permlink: "p1" },
  ],
  follows: ["bob", "carol", "bob"],
  communities: ["hive-1"],
};

beforeEach(() => {
  m.session = testSession("alice");
  m.limited = false;
  m.pending = [];
  m.query.mockReset();
  m.rpc.mockReset();
  m.query.mockImplementation(async (sql: string) => {
    if (sql.includes("hive_votes_view")) return [{ author: "bob", permlink: "p1", percent: 5000, rshares: "123" }];
    if (sql.includes("follows")) return [{ following_name: "bob" }];
    return [];
  });
});

describe("getViewerState", () => {
  it("adds the unread notification count only when asked, null when it cannot be read", async () => {
    expect(await getViewerState({ votes: [], follows: [], communities: [], notifications: true })).toEqual({
      status: "ok",
      state: { votes: {}, follows: {}, communities: {}, notifications: 3 },
    });
    m.unread.mockRejectedValueOnce(new Error("hafsql down"));
    const failed = await getViewerState({ votes: [], follows: [], communities: [], notifications: true });
    expect(failed.status === "ok" && failed.state.notifications).toBeNull();
    const unasked = await getViewerState({ votes: [], follows: [], communities: [] });
    expect(unasked.status === "ok" && "notifications" in unasked.state).toBe(false);
  });

  it("adds the session account's content choices only when asked, null when they cannot be read", async () => {
    const asked = await getViewerState({ votes: [], follows: [], communities: [], preferences: true });
    expect(asked).toEqual({ status: "ok", state: { votes: {}, follows: {}, communities: {}, preferences: { hideAutomated: false, locale: null } } });
    expect(m.preferences).toHaveBeenLastCalledWith("alice");
    m.preferences.mockRejectedValueOnce(new Error("db down"));
    const failed = await getViewerState({ votes: [], follows: [], communities: [], preferences: true });
    expect(failed.status === "ok" && failed.state.preferences).toBeNull();
    const calls = m.preferences.mock.calls.length;
    const unasked = await getViewerState({ votes: [], follows: [], communities: [] });
    expect(unasked.status === "ok" && "preferences" in unasked.state).toBe(false);
    expect(m.preferences.mock.calls.length).toBe(calls);
  });

  it("answers which of the authors asked for the viewer mutes (own and list mutes), from the cached follow graph", async () => {
    const asked = await getViewerState({ votes: [], follows: [], communities: [], muted: ["phisher", "bob", "troll"] });
    expect(asked.status === "ok" && asked.state.muted).toEqual({ bob: false, phisher: true, troll: true });
    expect(m.graph).toHaveBeenLastCalledWith("alice");
    expect(m.query).not.toHaveBeenCalled();
    // A degraded graph whose list mutes could not be read: only the own mutes; an unreadable graph: unknown.
    m.graph.mockResolvedValueOnce({ following: [], muted: ["troll"], listMuted: [], degraded: true });
    const degraded = await getViewerState({ votes: [], follows: [], communities: [], muted: ["phisher", "troll"] });
    expect(degraded.status === "ok" && degraded.state.muted).toEqual({ phisher: false, troll: true });
    m.graph.mockRejectedValueOnce(new Error("hafsql down"));
    const failed = await getViewerState({ votes: [], follows: [], communities: [], muted: ["phisher"] });
    expect(failed.status === "ok" && failed.state.muted).toBeNull();
    const unasked = await getViewerState({ votes: [], follows: [], communities: [] });
    expect(unasked.status === "ok" && "muted" in unasked.state).toBe(false);
  });

  it("reads each part in one query for the session's account and answers every item asked for", async () => {
    expect(await getViewerState(request)).toEqual({
      status: "ok",
      state: {
        votes: { "bob/p1": { weight: 5000, rshares: 123 }, "bob/p2": null },
        follows: { bob: true, carol: false },
        communities: { "hive-1": false },
      },
    });
    expect(m.query).toHaveBeenCalledTimes(3);
    for (const [, params] of m.query.mock.calls) expect(params[0]).toBe("alice");
    // Targets sorted and de-duplicated: the cache key does not depend on page order.
    expect(m.query.mock.calls.find(([sql]) => sql.includes("follows"))?.[1]).toEqual(["alice", ["bob", "carol"]]);
  });

  it("asks HafSQL nothing for parts not requested", async () => {
    await getViewerState({ votes: [], follows: ["bob"], communities: [] });
    expect(m.query).toHaveBeenCalledTimes(1);
  });

  it("degrades one part to unknown (null) when HafSQL times out, keeping the others", async () => {
    m.query.mockImplementation(async (sql: string) => {
      if (sql.includes("hive_votes_view")) throw new Error("timeout");
      return [];
    });
    const result = await getViewerState(request);
    expect(result).toMatchObject({ status: "ok", state: { votes: null, follows: { bob: false, carol: false }, communities: { "hive-1": false } } });
  });

  it("HafSQL down: votes from the account history, follows and joins from the Hive API, the same answer", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    voteHistory(10, 2);
    m.chainGraph.mockResolvedValueOnce({ following: ["bob", "dave"], muted: [] });
    m.chainSubscriptions.mockResolvedValueOnce([{ community: "hive-1", role: null }]);
    expect(await getViewerState(request)).toEqual({
      status: "ok",
      state: {
        votes: { "bob/p1": { weight: 5000, rshares: 123 }, "bob/p2": null },
        follows: { bob: true, carol: false },
        communities: { "hive-1": true },
      },
    });
  });

  it("HafSQL down and the history window too short (or the follow list capped) to say 'not voted': unknown, never a wrong no", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    voteHistory(1_000, 2);
    m.chainGraph.mockResolvedValueOnce({ following: ["bob"], muted: [], degraded: true });
    const result = await getViewerState(request);
    expect(result).toMatchObject({ status: "ok", state: { votes: null, follows: null } });
  });

  it("a history window reaching past the payout window covers every vote that can still count", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    voteHistory(1_000, 8);
    const result = await getViewerState({ votes: request.votes, follows: [], communities: [] });
    expect(result).toMatchObject({ state: { votes: { "bob/p1": { weight: 5000, rshares: 123 }, "bob/p2": null } } });
  });

  it("HafSQL and the Hive API both down: each part unknown, as before", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.rpc.mockRejectedValue(new Error("no node answered"));
    m.chainGraph.mockRejectedValueOnce(new Error("no node answered"));
    m.chainSubscriptions.mockRejectedValueOnce(new Error("no node answered"));
    expect(await getViewerState(request)).toEqual({ status: "ok", state: { votes: null, follows: null, communities: null } });
  });

  it("puts the viewer's pending actions on top of what HafSQL says", async () => {
    m.pending = [
      { kind: "vote", target: "bob/p2", value: -10_000 },
      { kind: "vote", target: "bob/p1", value: 0 },
      { kind: "follow", target: "carol", value: 1 },
      { kind: "community", target: "hive-1", value: 1 },
    ];
    const result = await getViewerState(request);
    expect(result).toMatchObject({
      state: { votes: { "bob/p1": null, "bob/p2": { weight: -10_000, rshares: 0 } }, follows: { bob: true, carol: true }, communities: { "hive-1": true } },
    });
  });

  it("reblogs: one keyed hivemind read for the session's account, pending reblogs on top, unknown when HafSQL is down", async () => {
    m.query.mockImplementation(async (sql: string) => (sql.includes("hive_reblogs") ? [{ author: "bob", permlink: "p1" }] : []));
    m.pending = [{ kind: "reblog", target: "carol/p3", value: 1 }];
    const reblogs = [
      { author: "bob", permlink: "p1" },
      { author: "bob", permlink: "p2" },
      { author: "carol", permlink: "p3" },
    ];
    const result = await getViewerState({ votes: [], follows: [], communities: [], reblogs });
    expect(result).toEqual({ status: "ok", state: { votes: {}, follows: {}, communities: {}, reblogs: { "bob/p1": true, "bob/p2": false, "carol/p3": true } } });
    expect(m.query).toHaveBeenCalledTimes(1);
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toContain("hivemind_app.hive_reblogs r ON r.post_id = hp.id");
    expect(sql).toContain("r.blogger_id = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)");
    expect(params[0]).toBe("alice");

    // Not asked: no read and no part.
    m.query.mockClear();
    const unasked = await getViewerState({ votes: [], follows: [], communities: [] });
    expect(unasked.status === "ok" && "reblogs" in unasked.state).toBe(false);
    expect(m.query).not.toHaveBeenCalled();

    // No bounded Hive API read says "have I reblogged": unknown (the button shows "not reblogged"; pressing it is harmless).
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    const down = await getViewerState({ votes: [], follows: [], communities: [], reblogs });
    expect(down.status === "ok" && down.state.reblogs).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuses without a session or over the limit, before any query", async () => {
    m.session = null;
    expect(await getViewerState(request)).toEqual({ status: "not-logged-in" });
    m.session = testSession("alice");
    m.limited = true;
    expect(await getViewerState(request)).toEqual({ status: "rate-limited" });
    expect(m.query).not.toHaveBeenCalled();
  });
});

describe("getViewerCommunities", () => {
  it("reads the session account's subscriptions once, with pending joins and leaves on top", async () => {
    m.query.mockResolvedValue([{ community_name: "hive-1" }, { community_name: "hive-2" }]);
    m.pending = [
      { kind: "community", target: "hive-3", value: 1 },
      { kind: "community", target: "hive-2", value: 0 },
      { kind: "follow", target: "bob", value: 1 },
    ];
    expect(await getViewerCommunities()).toEqual({ status: "ok", communities: [{ name: "hive-1" }, { name: "hive-3" }] });
    expect(m.query).toHaveBeenCalledTimes(1);
    expect(m.query.mock.calls[0][1][0]).toBe("alice");
  });

  it("answers not-logged-in, rate-limited and unavailable without guessing", async () => {
    m.session = null;
    expect(await getViewerCommunities()).toEqual({ status: "not-logged-in" });
    m.session = testSession("alice");
    m.limited = true;
    expect(await getViewerCommunities()).toEqual({ status: "rate-limited" });
    m.limited = false;
    m.query.mockRejectedValue(new Error("timeout"));
    expect(await getViewerCommunities()).toEqual({ status: "unavailable" });
  });
});

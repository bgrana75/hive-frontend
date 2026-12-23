import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost } from "@/test/bridge-fixtures";

/** A community's extras and an account's subscriptions with their Hive API fallback. */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { getCommunityExtras, readSubscriptions } = await import("./community.data");

/** What HafSQL's one extras query returns for hive-167922 (rules, team role 4+, pins newest first). */
const hafsqlExtras = {
  flag_text: "Content should be related to finance\nBe kind",
  team: [
    { account: "hive-167922", role: "owner", title: null },
    { account: "khaleelkazi", role: "admin", title: null },
    { account: "gerber", role: "mod", title: null },
    { account: "leofinance", role: "mod", title: null },
  ],
  pinned: [
    { author: "leofinance", permlink: "newer-pin" },
    { author: "leofinance", permlink: "older-pin" },
  ],
};

function node() {
  m.call.mockImplementation(async (method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) => {
    if (method === "bridge.get_community") {
      return schema.parse({
        name: "hive-167922",
        flag_text: "Content should be related to finance\nBe kind",
        team: [
          ["hive-167922", "owner", ""],
          ["khaleelkazi", "admin", ""],
          ["leofinance", "mod", ""],
          ["gerber", "mod", ""],
          ["someone", "member", "flair"],
        ],
      });
    }
    if (method === "bridge.get_ranked_posts") {
      return schema.parse([
        rawBridgePost({ author: "leofinance", permlink: "older-pin", created: "2026-11-01T00:00:00", stats: { gray: false, hide: false, is_pinned: true } }),
        rawBridgePost({ author: "leofinance", permlink: "newer-pin", created: "2026-12-01T00:00:00", stats: { gray: false, hide: false, is_pinned: true } }),
        rawBridgePost({ author: "bob", permlink: "not-pinned" }),
      ]);
    }
    if (method === "bridge.list_all_subscriptions") return schema.parse([["hive-167922", "LeoFinance", "admin", ""], ["hive-1", "One", "guest", ""]]);
    throw new Error(method);
  });
}

beforeEach(() => {
  m.query.mockReset();
  m.call.mockReset();
});

describe("getCommunityExtras with the Hive API fallback", () => {
  it("HafSQL down: the same rules, team and pins from bridge.get_community and get_ranked_posts", async () => {
    m.query.mockResolvedValueOnce([hafsqlExtras]);
    const primary = await getCommunityExtras("hive-167922");
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    node();
    expect(await getCommunityExtras("hive-167922")).toEqual(primary);
  });

  it("an unknown community is null", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.call.mockRejectedValue(new HiveRpcError("rpc", "bridge.get_community", "Assert Exception:community not found", { code: -32602 }));
    expect(await getCommunityExtras("hive-100002")).toBeNull();
  });

  it("both down: HafSQL's error (the page leaves the extras out)", async () => {
    const outage = new HafsqlUnavailableError();
    m.query.mockRejectedValue(outage);
    m.call.mockRejectedValue(new HiveRpcError("unavailable", "bridge.get_community", "no node answered"));
    await expect(getCommunityExtras("hive-167922")).rejects.toBe(outage);
  });
});

describe("readSubscriptions with the Hive API fallback", () => {
  it("HafSQL down: every subscription with the account's role (guest is no role)", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    node();
    expect(await readSubscriptions("acidyo", 200, { timeoutMs: 1_000, maxAttempts: 1 })).toEqual({
      value: [
        { community: "hive-167922", role: "admin" },
        { community: "hive-1", role: null },
      ],
      source: "fallback",
      reason: "breaker-open",
    });
  });
});

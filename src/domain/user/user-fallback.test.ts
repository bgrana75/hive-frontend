import { beforeEach, describe, expect, it, vi } from "vitest";

/** Profiles and follow lists with their Hive API fallback (bridge.get_profile(s), condenser get_followers / get_following). */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
// Each test reads the same account under other conditions: no sharing of a recent read between them.
vi.mock("@/domain/source/source.data", async (actual) => ({
  ...(await actual<typeof import("@/domain/source/source.data")>()),
  shareRecentRead: <T>(_key: string, run: () => Promise<T>) => run(),
}));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { getUserList, getUserProfile } = await import("./user.data");
const { rawReputationOf, reputationScore } = await import("./user");

const metadata = { profile: { name: "A. Feng", about: "Experience is everything.", location: "Earth", website: "https://hive.blog/@aafeng", cover_image: "https://images.hive.blog/c.png" } };
const hafsqlProfile = {
  name: "aafeng",
  created_at: new Date("2017-07-21T11:11:57Z"),
  reputation: "667489509314166",
  followers: 1655,
  following: 53,
  posting_json_metadata: JSON.stringify(metadata),
  json_metadata: null,
};
const bridgeProfile = (name = "aafeng") => ({
  id: 272754,
  name,
  stats: { rank: 0, followers: 1655, following: 53 },
  active: "2026-12-23T14:18:00",
  created: "2017-07-21T11:11:57",
  metadata,
  blacklists: [],
  post_count: 2982,
  reputation: 77.42,
});

beforeEach(() => {
  m.query.mockReset();
  m.call.mockReset();
});

describe("rawReputationOf", () => {
  it.each([77.42, 60, 25.5, 25, 12.3, 1, -3, -3.2])("gives back the same whole score for %s", (score) => {
    expect(reputationScore(rawReputationOf(score))).toBe(Math.floor(score));
  });
});

describe("getUserProfile with the Hive API fallback", () => {
  it("HafSQL down: the same profile from bridge.get_profile", async () => {
    m.query.mockResolvedValueOnce([hafsqlProfile]);
    const primary = await getUserProfile("aafeng");
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.call.mockImplementation(async (_method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) => schema.parse(bridgeProfile()));
    expect(await getUserProfile("aafeng")).toEqual(primary);
    expect(m.call).toHaveBeenCalledWith("bridge.get_profile", { account: "aafeng" }, expect.anything(), expect.anything());
  });

  it("an unknown account is null from either source", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.call.mockRejectedValue(new HiveRpcError("rpc", "bridge.get_profile", 'Assert Exception:[{"nobody": "account does not exist"}]', { code: -32602 }));
    expect(await getUserProfile("nobody")).toBeNull();
  });

  it("both down: HafSQL's error (the header shows its error state)", async () => {
    const outage = new HafsqlUnavailableError();
    m.query.mockRejectedValue(outage);
    m.call.mockRejectedValue(new HiveRpcError("unavailable", "bridge.get_profile", "no node answered"));
    await expect(getUserProfile("aafeng")).rejects.toBe(outage);
  });
});

describe("getUserList with the Hive API fallback", () => {
  it("HafSQL down: the first page by name from the node, degraded, with no next page", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.call.mockImplementation(async (method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) => {
      if (method === "condenser_api.get_followers") return schema.parse([{ follower: "alice", following: "aafeng", what: ["blog"] }]);
      if (method === "bridge.get_profiles") return schema.parse([bridgeProfile("alice")]);
      throw new Error(method);
    });
    const page = await getUserList("aafeng", "followers", null);
    expect(page).toMatchObject({ nextCursor: null, degraded: true });
    expect(page.users.map(({ name, reputation }) => [name, reputation])).toEqual([["alice", 77]]);
  });

  it("a later page needs HafSQL: its error stands", async () => {
    const outage = new HafsqlUnavailableError();
    m.query.mockRejectedValue(outage);
    await expect(getUserList("aafeng", "followers", { blockNum: 1, id: 2 })).rejects.toBe(outage);
    expect(m.call).not.toHaveBeenCalled();
  });
});

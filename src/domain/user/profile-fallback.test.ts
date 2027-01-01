import { afterEach, describe, expect, it, vi } from "vitest";

/** The profile row when neither HafSQL nor the Hive API answers: the last good one, else the error. */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { HafsqlReservedError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { accountPresence } = await import("./user.data");

const row = { name: "alice", created_at: new Date("2020-01-01T00:00:00Z"), reputation: "0", followers: 1, following: 1, post_count: 1, posting_json_metadata: "{}", json_metadata: "{}" };

afterEach(() => vi.useRealTimers());

describe("user.profile when every source fails", () => {
  it("answers from the last good row for an account read before, and is unavailable for one never read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    m.query.mockResolvedValueOnce([row]);
    await expect(accountPresence("alice")).resolves.toBe("exists");
    vi.setSystemTime(Date.now() + 60_000);
    m.query.mockRejectedValue(new HafsqlReservedError());
    m.call.mockRejectedValue(new HiveRpcError("busy", "bridge.get_profile", "no node has room"));
    await expect(accountPresence("alice")).resolves.toBe("exists");
    await expect(accountPresence("bob")).resolves.toBe("unavailable");
  });
});

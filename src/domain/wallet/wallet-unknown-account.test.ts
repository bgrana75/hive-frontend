import { describe, expect, it, vi } from "vitest";

/**
 * The wallet of an account that does not exist: the node rejects the delegation reads for it
 * (an assertion), which must give "no wallet" (the page's not-found), not an error in the stream.
 */

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call: m.rpc } }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(vi.fn().mockRejectedValue(new Error("HafSQL down"))));

const { getWallet } = await import("./wallet.data");

describe("getWallet for an unknown account", () => {
  it("is null even though the node rejects the account's delegation reads", async () => {
    m.rpc.mockImplementation(async (method: string) => {
      if (method === "condenser_api.get_accounts") return [];
      if (method === "condenser_api.get_dynamic_global_properties") {
        return { total_vesting_fund_hive: { units: "1" }, total_vesting_shares: { units: "1" }, hbd_interest_rate: 0 };
      }
      if (method === "condenser_api.get_current_median_history_price") return null;
      if (method.includes("vesting_delegations")) throw new Error("Assert Exception: account not found");
      return [];
    });
    await expect(getWallet("zzqqxx6")).resolves.toBeNull();
  });
});

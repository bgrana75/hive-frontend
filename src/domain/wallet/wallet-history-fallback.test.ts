import { beforeEach, describe, expect, it, vi } from "vitest";

/** Wallet history from the account history API (the fallback when HafSQL cannot answer). */

const call = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call } }));

const { chainHistoryRows, historyOperationFilter } = await import("./wallet.data");
const { toHistoryEntry } = await import("./wallet-history");
const { historyOpTypes } = await import("./wallet");

/** A transfer as account_history_api returns it (real answer on api.hive.blog, 2026-12-23). */
const transferOp = {
  op: { type: "transfer_operation", value: { to: "aafeng", from: "ecency", memo: "Daily curation share", amount: { nai: "@@000000021", amount: "502", precision: 3 } } },
  block: 112760243,
  trx_id: "c72d3ecd5bba7ef74fb153501c182f3a81714616",
  op_in_trx: 35,
  timestamp: "2026-12-22T23:58:36",
  virtual_op: false,
  operation_id: 0,
  trx_in_block: 0,
};
const transfer = [702662, transferOp];

beforeEach(() => call.mockReset());

/** The node's answer, checked by the caller's schema as the gateway does. */
const node = (answer: unknown) =>
  call.mockImplementation(async (_method: string, _params: unknown, schema?: { parse: (value: unknown) => unknown }) => (schema ? schema.parse(answer) : answer));

describe("historyOperationFilter", () => {
  it("sets bit n for each op type id, low below 64, high above, as exact decimal texts", () => {
    expect(historyOperationFilter([2, 3])).toEqual({ operation_filter_low: "12", operation_filter_high: "0" });
    expect(historyOperationFilter([63, 64])).toEqual({ operation_filter_low: "9223372036854775808", operation_filter_high: "1" });
  });
});

describe("chainHistoryRows", () => {
  it("reads the filtered page newest first, as HafSQL's rows, which the one mapper turns into entries", async () => {
    node({ history: [transfer, [702700, { ...transferOp, op: { type: "custom_json_operation", value: {} } }]] });
    const rows = await chainHistoryRows("aafeng", historyOpTypes("transfers"), null);
    expect(call).toHaveBeenNthCalledWith(
      1,
      "account_history_api.get_account_history",
      { account: "aafeng", start: -1, limit: 51, operation_filter_low: "4", operation_filter_high: "0" },
      expect.anything(),
      expect.anything(),
    );
    expect(rows).toEqual([{ seq: "702662", op_type_id: 2, timestamp: new Date("2026-12-22T23:58:36Z"), body: { value: transferOp.op.value } }]);
    const entry = toHistoryEntry({ seq: rows[0].seq, opTypeId: rows[0].op_type_id, at: rows[0].timestamp, body: rows[0].body?.value }, {
      account: "aafeng",
      ratio: { fundUnits: "1000", sharesUnits: "2000000000" },
      locale: "en",
    });
    expect(entry).toMatchObject({ id: "702662", kind: "transfer-in" });
  });

  it("continues below the cursor (the same sequence numbers as HafSQL), never asking past the start", async () => {
    node({ history: [] });
    await chainHistoryRows("aafeng", [2], "702662");
    expect(call.mock.calls[0][1]).toMatchObject({ start: 702661, limit: 51 });
    await chainHistoryRows("aafeng", [2], "10");
    expect(call.mock.calls[1][1]).toMatchObject({ start: 9, limit: 10 });
    expect(await chainHistoryRows("aafeng", [2], "0")).toEqual([]);
  });
});

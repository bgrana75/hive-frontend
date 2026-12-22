import { describe, expect, it, vi } from "vitest";

import { fetchHeadBlock, headBlockRef, sendTransaction } from "./chain";
import type { HiveRpcClient } from "./client";

describe("headBlockRef", () => {
  it("takes the low 16 bits of the block number and bytes 4–7 of the id, little-endian", () => {
    const ref = headBlockRef({
      head_block_number: 0x05f5e1ff,
      head_block_id: "05f5e1ff" + "78563412" + "00".repeat(12),
      time: "2026-12-22T10:00:00",
    });
    expect(ref).toEqual({ refBlockNum: 0xe1ff, refBlockPrefix: 0x12345678, time: new Date("2026-12-22T10:00:00Z") });
  });
});

describe("chain calls", () => {
  it("reads the dynamic global properties and validates them", async () => {
    const call = vi.fn(async () => ({ head_block_number: 1, head_block_id: "0".repeat(40), time: "2026-12-22T10:00:00" }));
    const client = { call } as unknown as HiveRpcClient;
    await expect(fetchHeadBlock(client)).resolves.toMatchObject({ refBlockNum: 1, refBlockPrefix: 0 });
    expect(call).toHaveBeenCalledWith("condenser_api.get_dynamic_global_properties", [], expect.anything(), { timeoutMs: 5_000 });
  });

  it("broadcasts with condenser_api.broadcast_transaction", async () => {
    const call = vi.fn(async () => ({}));
    await sendTransaction({ call } as unknown as HiveRpcClient, { signatures: [] });
    expect(call).toHaveBeenCalledWith("condenser_api.broadcast_transaction", [{ signatures: [] }], expect.anything(), { timeoutMs: 10_000 });
  });
});

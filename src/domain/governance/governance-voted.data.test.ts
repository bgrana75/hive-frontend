import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { assetSchema } from "@/domain/asset/asset";

import witnessesFixture from "./fixtures/witnesses.json";
import { GOVERNANCE } from "./governance";

const call = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => null }));
vi.mock("@/domain/wallet/wallet.data", () => ({
  getVestingRatio: async () => ({
    fundUnits: assetSchema.parse(witnessesFixture.total_vesting_fund_hive).units,
    sharesUnits: assetSchema.parse(witnessesFixture.total_vesting_shares).units,
  }),
}));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call } }));

const { getVotedWitnesses } = await import("./governance.data");

/** A chain of `total` witnesses by votes, wit0 first, each a copy of a real row under another name. */
function fakeChain(total: number) {
  const template = witnessesFixture.witnesses[2];
  const chain = Array.from({ length: total }, (_, index) => ({ ...template, owner: `wit${index}` }));
  call.mockImplementation(async (method: string, params: unknown, schema: z.ZodType) => {
    if (method === "condenser_api.get_dynamic_global_properties") return schema.parse({ head_block_number: witnessesFixture.head_block_number, time: "2026-12-28T16:00:00" });
    if (method === "condenser_api.get_witnesses_by_vote") {
      const [from, limit] = params as [string, number];
      const start = from ? chain.findIndex((row) => row.owner === from) : 0;
      return schema.parse(chain.slice(start, start + limit));
    }
    if (method === "database_api.find_witnesses") {
      const { owners } = params as { owners: string[] };
      return schema.parse({ witnesses: owners.filter((name) => name.startsWith("far")).map((owner) => ({ ...template, owner })) });
    }
    throw new Error(`unexpected ${method}`);
  });
  return chain;
}

const byVotePages = () => call.mock.calls.filter(([method]) => method === "condenser_api.get_witnesses_by_vote").length;

beforeEach(() => {
  call.mockReset();
});

describe("getVotedWitnesses", () => {
  it("walks the pages by votes for the real rank, and stops once every name is found", async () => {
    fakeChain(1_000);
    const pages = await getVotedWitnesses(["wit150", "wit2"]);
    expect(pages?.flatMap((page) => page.witnesses.map((w) => [w.account.name, w.rank]))).toEqual([
      ["wit2", 3],
      ["wit150", 151],
    ]);
    expect(byVotePages()).toBe(2);
    expect(call.mock.calls.some(([method]) => method === "database_api.find_witnesses")).toBe(false);
  });

  it("is bounded: past the pages walked, the rest is one read by name without a rank; a non-witness is left out", async () => {
    fakeChain(1_000);
    const pages = await getVotedWitnesses(["wit999", "faraway", "wit0"]);
    expect(byVotePages()).toBe(GOVERNANCE.votedWitnessPages);
    const finds = call.mock.calls.filter(([method]) => method === "database_api.find_witnesses");
    expect(finds).toHaveLength(1);
    expect(finds[0][1]).toEqual({ owners: ["faraway", "wit999"] });
    expect(pages?.flatMap((page) => page.witnesses.map((w) => [w.account.name, w.rank]))).toEqual([
      ["wit0", 1],
      ["faraway", null],
    ]);
  });

  it("stops at the end of a short chain", async () => {
    fakeChain(120);
    await getVotedWitnesses(["nobody"]);
    expect(byVotePages()).toBe(2);
  });
});

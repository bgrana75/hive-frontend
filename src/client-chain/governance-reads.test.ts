import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { HAFBE_API_NODES, PUBLIC_HIVE_NODES } from "@/config/hive-nodes";

import { createHafbeApi, type HafbeApi } from "./hafbe-api";
import { readVestingRatio, readWitnessVoters } from "./governance-reads";
import type { HiveApi } from "./hive-api";

// 1 HP = 2 VESTS: 1,000.000 HIVE in the fund against 2,000.000000 VESTS.
const globals = { total_vesting_fund_hive: "1000.000 HIVE", total_vesting_shares: "2000.000000 VESTS" };
const hive = (): HiveApi => ({ call: async <T,>(_method: string, _params: unknown, schema: z.ZodType<T>) => schema.parse(globals) });

const voters = {
  total_votes: 101,
  total_pages: 3,
  voters: [
    { voter_name: "whale", vests: "5000000000", account_vests: "1000000000", proxied_vests: "4000000000", timestamp: "2016-08-05T18:23:45" },
    { voter_name: "minnow", vests: 2000000, account_vests: 2000000, proxied_vests: 0, timestamp: "2024-01-02T03:04:05Z" },
  ],
};

describe("readWitnessVoters", () => {
  it("asks the block explorer for a page by weight, and reads weight and the proxied part in HP", async () => {
    const asked: { path: string; query: Record<string, string | number> }[] = [];
    const hafbe: HafbeApi = {
      get: async <T,>(path: string, query: Record<string, string | number>, schema: z.ZodType<T>) => {
        asked.push({ path, query });
        return schema.parse(voters);
      },
    };
    const page = await readWitnessVoters("gtg", "weight", "2", { hafbe, hive: hive() });
    expect(asked).toEqual([{ path: "/witnesses/gtg/voters", query: { page: 2, "page-size": 50, sort: "vests", direction: "desc" } }]);
    expect(page.total).toBe(101);
    expect(page.next).toBe("3");
    expect(page.voters[0]).toEqual({
      voter: expect.objectContaining({ name: "whale" }),
      weightHp: { units: "2500000", symbol: "HP" },
      proxiedHp: { units: "2000000", symbol: "HP" },
      votedAt: "2016-08-05T18:23:45.000Z",
    });
    expect(page.voters[1]).toMatchObject({ weightHp: { units: "1000" }, proxiedHp: { units: "0" }, votedAt: "2024-01-02T03:04:05.000Z" });

    await readWitnessVoters("gtg", "newest", null, { hafbe, hive: hive() });
    expect(asked[1].query).toMatchObject({ page: 1, sort: "timestamp" });
  });

  it("ends on the last page", async () => {
    const hafbe: HafbeApi = { get: async <T,>(_p: string, _q: unknown, schema: z.ZodType<T>) => schema.parse(voters) };
    expect((await readWitnessVoters("gtg", "weight", "3", { hafbe, hive: hive() })).next).toBeNull();
  });

  it("reads the share price once per tab for a while", async () => {
    const call = vi.fn(async <T,>(_m: string, _p: unknown, schema: z.ZodType<T>) => schema.parse(globals));
    const api = { call } as HiveApi;
    const later = Date.now() + 3_600_000;
    await readVestingRatio(api, later);
    await readVestingRatio(api, later + 60_000);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("the block explorer client", () => {
  it("only uses nodes the Content-Security-Policy already allows", () => {
    for (const node of HAFBE_API_NODES) expect(PUBLIC_HIVE_NODES).toContain(node);
  });

  it("fails over to the next node, sends no cookies or referrer, and validates the answer", async () => {
    const send = vi.fn(async (...[url]: [string, RequestInit?]) => (url.startsWith("https://a.example") ? new Response("busy", { status: 503 }) : Response.json(voters)));
    const api = createHafbeApi({ nodes: ["https://a.example", "https://b.example"], fetch: send as unknown as typeof fetch });
    const { z: zod } = await import("zod");
    const schema = zod.object({ total_votes: zod.number() });
    expect(await api.get("/witnesses/gtg/voters", { page: 1 }, schema)).toEqual({ total_votes: 101 });
    expect(await api.get("/witnesses/gtg/voters", { page: 1 }, schema)).toEqual({ total_votes: 101 });
    const urls = send.mock.calls.map(([url]) => url);
    expect(urls).toContain("https://b.example/hafbe-api/witnesses/gtg/voters?page=1");
    expect(send.mock.calls[0][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });

  it("says unavailable when no node answers", async () => {
    const api = createHafbeApi({ nodes: ["https://a.example"], fetch: (async () => new Response("", { status: 500 })) as unknown as typeof fetch });
    const { z: zod } = await import("zod");
    await expect(api.get("/x", {}, zod.object({}))).rejects.toMatchObject({ kind: "unavailable" });
  });
});

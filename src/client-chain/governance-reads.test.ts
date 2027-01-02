import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { HAFBE_API_NODES, PUBLIC_HIVE_NODES } from "@/config/hive-nodes";

import proposalsFixture from "@/domain/governance/fixtures/proposals.json";

import { createHafbeApi, type HafbeApi } from "./hafbe-api";
import { readAccountProposalVotes, readAccountWitnessVotes, readVestingRatio, readWitnessVoters } from "./governance-reads";
import { HiveApiError, type HiveApi } from "./hive-api";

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

  it("a 404 is an unknown key, not a failover", async () => {
    const send = vi.fn(async () => Response.json({ code: 404 }, { status: 404 }));
    const api = createHafbeApi({ nodes: ["https://a.example", "https://b.example"], fetch: send as unknown as typeof fetch });
    const { z: zod } = await import("zod");
    await expect(api.get("/witnesses/nobody", {}, zod.object({}))).rejects.toMatchObject({ kind: "unknown" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("says unavailable when no node answers", async () => {
    const api = createHafbeApi({ nodes: ["https://a.example"], fetch: (async () => new Response("", { status: 500 })) as unknown as typeof fetch });
    const { z: zod } = await import("zod");
    await expect(api.get("/x", {}, zod.object({}))).rejects.toMatchObject({ kind: "unavailable" });
  });
});

/** A node that answers from a table of methods, recording what it was asked. */
function fakeHive(answers: Record<string, (params: unknown) => unknown>): HiveApi & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    call: async <T,>(method: string, params: unknown, schema: z.ZodType<T>) => {
      asked.push(method);
      return schema.parse(answers[method]!(params));
    },
  };
}

const explorerWitness = (name: string, rank: number) => ({
  witness_name: name,
  rank,
  url: "https://example.org/",
  vests: "2000000000",
  missed_blocks: 7,
  last_confirmed_block_num: 990,
  signing_key: "STM5abc",
  price_feed: 0.236,
  feed_updated_at: "2026-12-28T15:42:03",
  version: "1.28.10",
  voters_num: 1000,
});

describe("readAccountWitnessVotes", () => {
  const head = { ...globals, head_block_number: 1_000, time: "2026-12-28T16:00:00" };

  it("reads the account's witnesses from the explorer, with rank and facts through toWitness, by rank; a gone witness is left out", async () => {
    const hive = fakeHive({
      "condenser_api.get_accounts": () => [{ name: "alice", witness_votes: ["zed", "gone", "abc"], proxy: "" }],
      "condenser_api.get_dynamic_global_properties": () => head,
    });
    const paths: string[] = [];
    const hafbe: HafbeApi = {
      get: async <T,>(path: string, _q: unknown, schema: z.ZodType<T>) => {
        paths.push(path);
        if (path === "/witnesses/gone") throw new HiveApiError("unknown", "not found");
        return schema.parse(explorerWitness(path.split("/").at(-1) as string, path.endsWith("zed") ? 3 : 41));
      },
    };
    const votes = await readAccountWitnessVotes("alice", { hive, hafbe });
    expect(paths.sort()).toEqual(["/witnesses/abc", "/witnesses/gone", "/witnesses/zed"]);
    expect(votes?.proxy).toBeNull();
    expect(votes?.witnesses.witnesses.map((w) => [w.account.name, w.rank])).toEqual([
      ["zed", 3],
      ["abc", 41],
    ]);
    expect(votes?.witnesses.witnesses[0]).toMatchObject({
      votesHp: { units: "1000000", symbol: "HP" },
      missedBlocks: 7,
      lastBlockAgeSeconds: 30,
      version: "1.28.10",
      status: "active",
      feed: { price: { units: "236", symbol: "HBD" } },
    });
    expect(votes?.witnesses.asOf).toBe("2026-12-28T16:00:00.000Z");
  });

  it("under a proxy, names it and reads nothing more; an unknown account is null", async () => {
    const hive = fakeHive({ "condenser_api.get_accounts": () => [{ name: "alice", witness_votes: [], proxy: "blocktrades" }] });
    const hafbe: HafbeApi = { get: vi.fn() };
    expect(await readAccountWitnessVotes("alice", { hive, hafbe })).toMatchObject({ proxy: "blocktrades", witnesses: { witnesses: [] } });
    expect(hive.asked).toEqual(["condenser_api.get_accounts"]);
    expect(hafbe.get).not.toHaveBeenCalled();
    expect(await readAccountWitnessVotes("nobody", { hive: fakeHive({ "condenser_api.get_accounts": () => [] }), hafbe })).toBeNull();
  });
});

describe("readAccountProposalVotes", () => {
  const rows = proposalsFixture.proposals;
  const byId = (id: number) => rows.find((row) => row.id === id)!;

  it("keeps only the account's votes, ended ones included, active first with funding, then upcoming, then ended", async () => {
    const ended = { ...byId(117), id: 50, status: "expired" };
    const hive = fakeHive({
      "database_api.list_proposal_votes": () => ({
        proposal_votes: [
          { voter: "alice", proposal: ended },
          { voter: "alice", proposal: byId(396) },
          { voter: "alice", proposal: byId(373) },
          { voter: "alice", proposal: byId(117) },
          { voter: "bob", proposal: byId(379) },
        ],
      }),
      "database_api.list_proposals": () => ({ proposals: rows.filter((row) => row.status === "active") }),
      "condenser_api.get_accounts": () => [{ name: "hive.fund", hbd_balance: "23236824.483 HBD" }],
      "condenser_api.get_dynamic_global_properties": () => globals,
    });
    const proposals = await readAccountProposalVotes("alice", hive);
    expect(proposals.map((p) => [p.id, p.status, p.funding])).toEqual([
      [373, "active", "funded"],
      [117, "active", "unfunded"],
      [396, "upcoming", null],
      [50, "expired", null],
    ]);
  });

  it("reads no funding when nothing is active, and nothing more for no votes", async () => {
    const hive = fakeHive({
      "database_api.list_proposal_votes": () => ({ proposal_votes: [{ voter: "alice", proposal: byId(396) }] }),
      "condenser_api.get_dynamic_global_properties": () => globals,
    });
    expect((await readAccountProposalVotes("alice", hive)).map((p) => p.id)).toEqual([396]);
    expect(hive.asked).not.toContain("database_api.list_proposals");
    const none = fakeHive({ "database_api.list_proposal_votes": () => ({ proposal_votes: [{ voter: "bob", proposal: byId(396) }] }) });
    expect(await readAccountProposalVotes("alice", none)).toEqual([]);
    expect(none.asked).toEqual(["database_api.list_proposal_votes"]);
  });
});

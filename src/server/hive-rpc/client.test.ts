import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  createHiveRpcClient,
  HiveRpcError,
  MAX_NODES_PER_CALL,
  NODE_COOLDOWN_MS,
  NODE_FAILURE_THRESHOLD,
  RATE_LIMIT_COOLDOWN_MS,
  retryAfterMs,
  type HiveRpcLimits,
  type HiveRpcShare,
} from "./client";

const NODES = ["https://a.example", "https://b.example", "https://c.example", "https://d.example"];
const anything = z.unknown();

type Reply = unknown | Error | "hang" | { status: number; retryAfter?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A fake fetch: per node, a queue of replies (the last one repeats). Records every request. */
function fakeFetch(replies: Record<string, Reply[]>) {
  const calls: { node: string; body: { method: string; params: unknown } }[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const node = String(input);
    calls.push({ node, body: JSON.parse(String(init?.body)) });
    const queue = replies[node] ?? [new Error("no reply configured")];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    if (reply === "hang") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    }
    if (reply instanceof Error) throw reply;
    if (typeof reply === "object" && reply !== null && "status" in reply) {
      const { status, retryAfter } = reply as { status: number; retryAfter?: string };
      return new Response("busy", { status, headers: retryAfter ? { "Retry-After": retryAfter } : {} });
    }
    return json(reply);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

const GENEROUS: HiveRpcLimits = {
  maxCallsPerSecond: 1000,
  nodeMaxCallsPerSecond: 1000,
  nodeMaxConcurrent: 100,
  anonymousMaxCallsPerSecond: 1000,
  anonymousPageMaxCallsPerSecond: 1000,
  crawlerMaxCallsPerSecond: 1000,
};

/** A client that always starts at the first node (rotation has its own test). */
function setup(
  replies: Record<string, Reply[]>,
  { limits = {}, rotate = false, share = () => "priority" }: { limits?: Partial<HiveRpcLimits>; rotate?: boolean; share?: () => HiveRpcShare } = {},
) {
  let time = 0;
  const fake = fakeFetch(replies);
  const client = createHiveRpcClient({
    nodes: NODES,
    fetch: fake.fetchFn,
    now: () => time,
    limits: { ...GENEROUS, ...limits },
    startAt: rotate ? undefined : () => 0,
    shareOf: share,
  });
  return { client, ...fake, advance: (ms: number) => (time += ms) };
}

const ok = (result: unknown) => ({ jsonrpc: "2.0", id: 1, result });

describe("hive-rpc client", () => {
  it("sends a JSON-RPC 2.0 request and validates the result", async () => {
    const { client, calls } = setup({ "https://a.example": [ok({ head_block_number: 7 })] });
    const result = await client.call(
      "condenser_api.get_dynamic_global_properties",
      [],
      z.object({ head_block_number: z.number() }),
    );
    expect(result).toEqual({ head_block_number: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      jsonrpc: "2.0",
      method: "condenser_api.get_dynamic_global_properties",
      params: [],
    });
  });

  it("passes object params through unwrapped (rc_api) and array params as arrays", async () => {
    const { client, calls } = setup({ "https://a.example": [ok({ rc_accounts: [] })] });
    await client.call("rc_api.find_rc_accounts", { accounts: ["alice"] }, anything);
    await client.call("condenser_api.get_accounts", [["alice"]], anything);
    expect(calls[0].body.params).toEqual({ accounts: ["alice"] });
    expect(calls[1].body.params).toEqual([["alice"]]);
  });

  it("fails over on network errors, HTTP errors and non-JSON-RPC bodies", async () => {
    const { client, calls } = setup({
      "https://a.example": [new TypeError("fetch failed")],
      "https://b.example": [{ status: 503 }],
      "https://c.example": [ok(1)],
    });
    await expect(client.call("m", [], anything)).resolves.toBe(1);
    expect(calls.map((call) => call.node)).toEqual(NODES.slice(0, 3));
  });

  it("fails over when a node times out", async () => {
    const { client, calls } = setup({
      "https://a.example": ["hang"],
      "https://b.example": [ok("from b")],
    });
    await expect(client.call("m", [], anything, { timeoutMs: 20 })).resolves.toBe("from b");
    expect(calls.map((call) => call.node)).toEqual(NODES.slice(0, 2));
  });

  it("fails over on a node-side JSON-RPC error (-32603)", async () => {
    const { client } = setup({
      "https://a.example": [{ jsonrpc: "2.0", id: 1, error: { code: -32603, message: "Internal" } }],
      "https://b.example": [ok(2)],
    });
    await expect(client.call("m", [], anything)).resolves.toBe(2);
  });

  it("does not fail over on a request error, and reports its code", async () => {
    const { client, calls } = setup({
      "https://a.example": [
        { jsonrpc: "2.0", id: 1, error: { code: -32000, message: "Bad Cast: array_type to Object" } },
      ],
    });
    const error: unknown = await client
      .call("rc_api.find_rc_accounts", [{}], anything)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HiveRpcError);
    expect(error).toMatchObject({ kind: "rpc", code: -32000, method: "rc_api.find_rc_accounts" });
    expect(String(error)).toContain("Bad Cast");
    expect(calls).toHaveLength(1);
  });

  it("reports a result that does not match the schema as invalid-response", async () => {
    const { client } = setup({ "https://a.example": [ok({ head_block_number: "seven" })] });
    await expect(
      client.call("m", [], z.object({ head_block_number: z.number() })),
    ).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("gives up after MAX_NODES_PER_CALL nodes with an unavailable error", async () => {
    const down = [new TypeError("fetch failed")];
    const { client, calls } = setup(Object.fromEntries(NODES.map((node) => [node, down])));
    const error: unknown = await client.call("m", [], anything).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "unavailable" });
    expect(calls).toHaveLength(MAX_NODES_PER_CALL);
  });

  it("skips a node that keeps failing until its cooldown ends", async () => {
    const { client, calls, advance } = setup({
      "https://a.example": [new TypeError("fetch failed")],
      "https://b.example": [ok("b")],
    });
    for (let i = 0; i < NODE_FAILURE_THRESHOLD; i++) await client.call("m", [], anything);
    calls.length = 0;

    await client.call("m", [], anything);
    expect(calls.map((call) => call.node)).toEqual(["https://b.example"]);

    advance(NODE_COOLDOWN_MS);
    calls.length = 0;
    await client.call("m", [], anything);
    expect(calls.map((call) => call.node)).toEqual(["https://a.example", "https://b.example"]);
  });

  it("stops at once when the caller aborts", async () => {
    const { client, calls } = setup({ "https://a.example": ["hang"] });
    const controller = new AbortController();
    const pending = client.call("m", [], anything, { signal: controller.signal });
    controller.abort(new Error("caller gave up"));
    await expect(pending).rejects.toThrow("caller gave up");
    expect(calls).toHaveLength(1);
  });

  it("spreads calls: each call starts at the next node", async () => {
    const replies = Object.fromEntries(NODES.map((node) => [node, [ok(node)]]));
    const { client, calls } = setup(replies, { rotate: true });
    for (let i = 0; i < NODES.length + 1; i++) await client.call("m", [], anything);
    expect(calls.map((call) => call.node)).toEqual([...NODES, NODES[0]]);
  });

  it("leaves a node that rate-limits us alone for its Retry-After, not counting it as a failure", async () => {
    const { client, calls, advance } = setup({
      "https://a.example": [{ status: 429, retryAfter: "120" }, ok("a")],
      "https://b.example": [ok("b")],
    });
    await expect(client.call("m", [], anything)).resolves.toBe("b");
    expect(client.stats().nodes[0]).toMatchObject({ state: "cooling", rateLimited: 1, failures: 0 });
    calls.length = 0;
    advance(119_000);
    await client.call("m", [], anything);
    expect(calls.map((call) => call.node)).toEqual(["https://b.example"]);
    advance(1_000);
    calls.length = 0;
    await expect(client.call("m", [], anything)).resolves.toBe("a");
    expect(client.stats().nodes[0].state).toBe("healthy");
  });

  it("backs off longer on each rate limit in a row without Retry-After, and 503 + Retry-After is a rate limit too", async () => {
    const { client, calls, advance } = setup({
      "https://a.example": [{ status: 429 }, { status: 503, retryAfter: "1" }, { status: 429 }],
      "https://b.example": [ok("b")],
    });
    await client.call("m", [], anything);
    advance(RATE_LIMIT_COOLDOWN_MS);
    await client.call("m", [], anything); // a: 503 + Retry-After 1 s
    advance(1_000);
    await client.call("m", [], anything); // a: 429 again, third in a row: 4 × the base
    calls.length = 0;
    advance(RATE_LIMIT_COOLDOWN_MS * 4 - 1);
    await client.call("m", [], anything);
    expect(calls.map((call) => call.node)).toEqual(["https://b.example"]);
    expect(client.stats().nodes[0]).toMatchObject({ rateLimited: 3, failures: 0 });
  });

  it("fails fast (busy) when every node is rate-limiting us", async () => {
    const limited = [{ status: 429 }];
    const { client, calls } = setup(Object.fromEntries(NODES.map((node) => [node, limited])), {});
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "unavailable" });
    await client.call("m", [], anything).catch(() => {});
    calls.length = 0;
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    expect(calls).toHaveLength(0);
    expect(client.stats()).toMatchObject({ refused: 1, refusedBy: { nodes: 1 } });
  });

  it("keeps to the per-node concurrency cap and the global per-second budget", async () => {
    const hang = ["hang"];
    const capped = setup({ "https://a.example": hang, "https://b.example": hang, "https://c.example": hang, "https://d.example": hang }, {
      limits: { nodeMaxConcurrent: 1 },
    });
    const controller = new AbortController();
    for (let i = 0; i < 4; i++) void capped.client.call("m", [], anything, { signal: controller.signal }).catch(() => {});
    await new Promise((r) => setTimeout(r, 0));
    await expect(capped.client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    controller.abort();

    const budget = setup({ "https://a.example": [ok(1)] }, { limits: { maxCallsPerSecond: 2 } });
    await budget.client.call("m", [], anything);
    await budget.client.call("m", [], anything);
    await expect(budget.client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    budget.advance(500);
    await expect(budget.client.call("m", [], anything)).resolves.toBe(1);
  });

  it("caps anonymous page reads and anonymous calls inside the budget, keeping room for existence checks and signed-in readers", async () => {
    let share: HiveRpcShare = "anonymous-page";
    const { client, advance } = setup(
      { "https://a.example": [ok(1)] },
      { limits: { maxCallsPerSecond: 4, anonymousMaxCallsPerSecond: 3, anonymousPageMaxCallsPerSecond: 2 }, share: () => share },
    );
    await client.call("m", [], anything);
    await client.call("m", [], anything);
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    share = "anonymous-check";
    await expect(client.call("m", [], anything)).resolves.toBe(1);
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    share = "priority";
    await expect(client.call("m", [], anything)).resolves.toBe(1);
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    expect(client.stats()).toMatchObject({ refusedBy: { "anonymous-pages": 1, anonymous: 1, budget: 1, nodes: 0 } });
    // A refused call spends nothing: after a second each share has its full room again.
    advance(1_000);
    share = "anonymous-page";
    await client.call("m", [], anything);
    await client.call("m", [], anything);
  });

  it("gives verified search engines their own share, and never tries a call whose page the browser reads", async () => {
    let share: HiveRpcShare = "crawler";
    const { client, calls } = setup({ "https://a.example": [ok(1)] }, { limits: { maxCallsPerSecond: 4, crawlerMaxCallsPerSecond: 1 }, share: () => share });
    await expect(client.call("m", [], anything)).resolves.toBe(1);
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    share = "browser";
    const before = calls.length;
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
    expect(calls.length).toBe(before);
    share = "priority";
    await expect(client.call("m", [], anything)).resolves.toBe(1);
    expect(client.stats()).toMatchObject({ refusedBy: { crawlers: 1, "browser-reads": 1 } });
  });

  it("keeps the budget within the nodes' own caps, shrinking the anonymous shares with it", () => {
    const { client } = setup({}, { limits: { maxCallsPerSecond: 32, nodeMaxCallsPerSecond: 4, anonymousMaxCallsPerSecond: 24, anonymousPageMaxCallsPerSecond: 16 } });
    expect(client.stats()).toMatchObject({ maxCallsPerSecond: 16, anonymous: { maxCallsPerSecond: 12 }, anonymousPages: { maxCallsPerSecond: 8 } });
  });

  it("spends no budget on a node without room: the next node takes the call", async () => {
    const { client } = setup({ "https://a.example": [ok("a")], "https://b.example": [ok("b")] }, { limits: { maxCallsPerSecond: 2, nodeMaxCallsPerSecond: 1 } });
    await expect(client.call("m", [], anything)).resolves.toBe("a");
    await expect(client.call("m", [], anything)).resolves.toBe("b");
    await expect(client.call("m", [], anything)).rejects.toMatchObject({ kind: "busy" });
  });

  it("reads Retry-After as seconds or an HTTP date", () => {
    expect(retryAfterMs("30", 0)).toBe(30_000);
    expect(retryAfterMs(new Date(90_000).toUTCString(), 0)).toBe(90_000);
    expect(retryAfterMs(null, 0)).toBeNull();
    expect(retryAfterMs("soon", 0)).toBeNull();
  });
});

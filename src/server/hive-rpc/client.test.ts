import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  createHiveRpcClient,
  HiveRpcError,
  MAX_NODES_PER_CALL,
  NODE_COOLDOWN_MS,
  NODE_FAILURE_THRESHOLD,
} from "./client";

const NODES = ["https://a.example", "https://b.example", "https://c.example", "https://d.example"];
const anything = z.unknown();

type Reply = unknown | Error | "hang" | { status: number };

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
      return new Response("busy", { status: (reply as { status: number }).status });
    }
    return json(reply);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

function setup(replies: Record<string, Reply[]>) {
  let time = 0;
  const fake = fakeFetch(replies);
  const client = createHiveRpcClient({ nodes: NODES, fetch: fake.fetchFn, now: () => time });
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
});

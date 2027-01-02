import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createHiveApi, HiveApiError, NODE_REST_MS } from "./hive-api";

const NODES = ["https://a.example", "https://b.example", "https://c.example"];
const ok = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });

function setup(reply: (node: string) => Response | Promise<Response>) {
  const calls: { node: string; init: RequestInit }[] = [];
  let now = 0;
  const fetch = vi.fn(async (node: string | URL | Request, init?: RequestInit) => {
    calls.push({ node: String(node), init: init ?? {} });
    // As fetch does: the call's signal (its timeout) aborts it.
    const aborted = new Promise<never>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    return Promise.race([reply(String(node)), aborted]);
  }) as unknown as typeof globalThis.fetch;
  const api = createHiveApi({ nodes: NODES, fetch, now: () => now, timeoutMs: 50 });
  return { api, calls, advance: (ms: number) => (now += ms) };
}

describe("the browser's Hive API client", () => {
  it("starts each call at the next node in turn, and validates the answer with the schema", async () => {
    const { api, calls } = setup(() => ok({ n: 1 }));
    for (let index = 0; index < 3; index++) await expect(api.call("m", {}, z.object({ n: z.number() }))).resolves.toEqual({ n: 1 });
    expect(new Set(calls.map(({ node }) => node)).size).toBe(3);
  });

  it("sends nothing about the reader: no cookies, no referrer, no cache, a JSON-RPC body only", async () => {
    const { api, calls } = setup(() => ok(1));
    await api.call("bridge.get_post", { author: "a", permlink: "p" }, z.number());
    const { init } = calls[0];
    expect(init).toMatchObject({ method: "POST", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({ jsonrpc: "2.0", id: 1, method: "bridge.get_post", params: { author: "a", permlink: "p" } });
  });

  it("fails over on a rate limit, a server error, a network error and a timeout; a failed node rests", async () => {
    const answers: Record<string, () => Response | Promise<Response>> = {
      "https://a.example": () => new Response("slow down", { status: 429 }),
      "https://b.example": () => Promise.reject(new TypeError("network")),
      "https://c.example": () => ok("c"),
    };
    const { api, calls, advance } = setup((node) => answers[node]());
    for (let index = 0; index < 3; index++) await expect(api.call("m", [], z.string())).resolves.toBe("c");
    // a and b rest after failing: later calls go to c first.
    const before = calls.length;
    await api.call("m", [], z.string());
    expect(calls.slice(before).map(({ node }) => node)).toEqual(["https://c.example"]);
    advance(NODE_REST_MS + 1);
    answers["https://c.example"] = () => new Response("down", { status: 503 });
    answers["https://a.example"] = () => new Promise((resolve) => setTimeout(() => resolve(ok("late")), 500));
    answers["https://b.example"] = () => ok("b");
    await expect(api.call("m", [], z.string())).resolves.toBe("b");
  });

  it("fails over on an answer that is not JSON-RPC (an error page with status 200) or does not parse", async () => {
    const answers: Record<string, () => Response> = {
      "https://a.example": () => new Response("<html>busy</html>", { status: 200 }),
      "https://b.example": () => ok("not a number"),
      "https://c.example": () => ok(7),
    };
    const { api } = setup((node) => answers[node]!());
    for (let index = 0; index < 3; index++) await expect(api.call("m", [], z.number())).resolves.toBe(7);
  });

  it("says `unknown` for a key the node says does not exist, `unavailable` when no node answers, `invalid` for a bad answer", async () => {
    const unknown = setup(() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Post a/b does not exist" } })));
    await expect(unknown.api.call("m", [], z.string())).rejects.toMatchObject({ kind: "unknown" });
    const down = setup(() => new Response("", { status: 502 }));
    await expect(down.api.call("m", [], z.string())).rejects.toBeInstanceOf(HiveApiError);
    await expect(down.api.call("m", [], z.string())).rejects.toMatchObject({ kind: "unavailable" });
    const bad = setup(() => ok({ not: "a string" }));
    await expect(bad.api.call("m", [], z.string())).rejects.toMatchObject({ kind: "invalid" });
  });
});

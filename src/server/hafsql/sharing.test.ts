import { describe, expect, it, vi } from "vitest";

import { hafsqlAllowed, type RequestAccess } from "@/server/request-access";

import { createHafsqlClient, type HafsqlConnection, type HafsqlPool } from "./client";
import { HafsqlBusyError, HafsqlReservedError, hafsqlOutageOf } from "./errors";
import { createFallbackReader } from "./fallback";

/**
 * Sharing the public HafSQL node (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL"): an anonymous request
 * never reaches it, a signed-in one does within the queries-per-second budget, and jobs (no request)
 * are neither reserved nor rate-limited.
 */

const SIGNED_IN: RequestAccess = { signedIn: true };
const ANONYMOUS: RequestAccess = { signedIn: false };

function fakePool() {
  const connection: HafsqlConnection = { query: vi.fn(async () => ({ rows: [{ one: 1 }] })), release: () => {} };
  const pool: HafsqlPool = { connect: vi.fn(async () => connection), end: async () => {} };
  return { pool, createPool: vi.fn(() => pool) };
}

function clientFor(access: RequestAccess | undefined, { maxQueriesPerSecond = 100, now = (): number => 0 }: { maxQueriesPerSecond?: number; now?: () => number } = {}) {
  const fake = fakePool();
  const client = createHafsqlClient({
    createPool: fake.createPool,
    access: () => access,
    allowed: (current) => hafsqlAllowed(current, true),
    maxQueriesPerSecond,
    now,
  });
  return { client, ...fake };
}

describe("HafSQL for signed-in readers only", () => {
  it("never reaches the node for an anonymous request", async () => {
    const { client, pool, createPool } = clientFor(ANONYMOUS);
    await expect(client.query("SELECT 1")).rejects.toBeInstanceOf(HafsqlReservedError);
    expect(createPool).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
    expect(client.stats()).toMatchObject({ refused: 1, refusedBy: { reserved: 1, rate: 0, busy: 0 } });
    expect(hafsqlOutageOf(new HafsqlReservedError())).toBe("reserved");
  });

  it("queries for a signed-in request, and outside a request (jobs)", async () => {
    for (const access of [SIGNED_IN, undefined]) {
      const { client, pool } = clientFor(access);
      await expect(client.query("SELECT 1")).resolves.toEqual([{ one: 1 }]);
      expect(pool.connect).toHaveBeenCalledTimes(1);
    }
  });

  it("lets everyone query when HAFSQL_SIGNED_IN_ONLY is off", () => {
    expect(hafsqlAllowed(ANONYMOUS, false)).toBe(true);
    expect(hafsqlAllowed(ANONYMOUS, true)).toBe(false);
    expect(hafsqlAllowed(undefined, true)).toBe(true);
    expect(hafsqlAllowed({ signedIn: false, healthCheck: true }, true)).toBe(true);
  });
});

describe("the queries-per-second budget", () => {
  it("refuses request-time queries beyond it as busy (the Hive API answers), and refills", async () => {
    let time = 0;
    const { client } = clientFor(SIGNED_IN, { maxQueriesPerSecond: 2, now: () => time });
    await client.query("SELECT 1");
    await client.query("SELECT 2");
    const refused = await client.query("SELECT 3").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HafsqlBusyError);
    expect(hafsqlOutageOf(refused)).toBe("busy");
    expect(client.stats()).toMatchObject({ refusedBy: { rate: 1 }, maxQueriesPerSecond: 2 });
    time += 500;
    await expect(client.query("SELECT 4")).resolves.toHaveLength(1);
  });

  it("does not apply to jobs (no request)", async () => {
    const { client } = clientFor(undefined, { maxQueriesPerSecond: 1 });
    for (let i = 0; i < 5; i++) await client.query("SELECT 1");
    expect(client.stats().refused).toBe(0);
  });
});

describe("readWithFallback for an anonymous request", () => {
  const log = { info: () => {}, error: () => {} };

  it("never starts the primary: the Hive API answers, reason reserved", async () => {
    const reader = createFallbackReader({ forced: false, log, allowed: () => false });
    const primary = vi.fn(async () => "hafsql");
    const result = await reader.read({ name: "t", budget: "lookup", primary, fallback: async () => "rpc" });
    expect(result).toEqual({ value: "rpc", source: "fallback", reason: "reserved" });
    expect(primary).not.toHaveBeenCalled();
    expect(reader.stats()).toMatchObject({ total: 0, lastAt: null, byReason: { reserved: 1 } });
  });

  it("takes the Hive API's not-found as the answer (it is the only source asked)", async () => {
    const reader = createFallbackReader({ forced: false, log, allowed: () => false });
    const result = await reader.read<string[]>({ name: "t", budget: "lookup", primary: async () => ["x"], fallback: async () => [], isMiss: (rows) => rows.length === 0 });
    expect(result).toMatchObject({ value: [], missConfirmed: true });
  });

  it("throws the reserved error when the Hive API fails too, so callers degrade as for an outage", async () => {
    const reader = createFallbackReader({ forced: false, log, allowed: () => false });
    const error = await reader
      .read({ name: "t", budget: "lookup", primary: async () => 1, fallback: async () => Promise.reject(new Error("429")) })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HafsqlReservedError);
    expect(hafsqlOutageOf(error)).toBe("reserved");
  });

  it("runs the primary for a signed-in request", async () => {
    const reader = createFallbackReader({ forced: false, log, allowed: () => true });
    await expect(reader.read({ name: "t", budget: "lookup", primary: async () => "hafsql", fallback: async () => "rpc" })).resolves.toEqual({ value: "hafsql", source: "primary" });
  });
});

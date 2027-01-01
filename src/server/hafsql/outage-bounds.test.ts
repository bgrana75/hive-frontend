import { afterEach, describe, expect, it, vi } from "vitest";

import { createCircuitBreaker } from "@/server/circuit-breaker";
import { withReadSignal } from "@/server/read-signal";

import { BREAKER_FAILURE_THRESHOLD, createHafsqlClient, HAFSQL_MAX_WAITING, HAFSQL_POOL_SIZE, type HafsqlConnection, type HafsqlPool } from "./client";
import { HafsqlAbandonedError, HafsqlBusyError, HafsqlUnavailableError, hafsqlOutageOf } from "./errors";
import { createFallbackReader, FALLBACK_BUDGET_MS, FALLBACK_DEADLINE_MS, FALLBACK_LOG_INTERVAL_MS } from "./fallback";

/**
 * What a slow or hung HafSQL may cost the process (docs/HAFSQL_NOTES.md §16 "Outage bounds"):
 * queries holding or waiting for a connection are bounded, abandoned reads stop, misses count for
 * the breaker, a read holds its caller at most budget + fallback deadline, and logs are summarised.
 */

afterEach(() => vi.useRealTimers());

/** A pool whose connect() waits until the test hands out a connection (a saturated or hung node). */
function hangingPool(query: HafsqlConnection["query"] = async () => ({ rows: [] })) {
  const waiters: ((connection: HafsqlConnection) => void)[] = [];
  const released: (Error | boolean | undefined)[] = [];
  const pool: HafsqlPool = {
    connect: vi.fn(() => new Promise<HafsqlConnection>((resolve) => waiters.push(resolve))),
    end: async () => {},
  };
  const connection: HafsqlConnection = { query, release: (error) => released.push(error) };
  return { pool, waiters, released, handOut: () => waiters.shift()?.(connection) };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("hafsql client outage bounds", () => {
  it("refuses a query at once when the pool and its queue are full (busy), without counting a failure", async () => {
    const fake = hangingPool();
    const breaker = createCircuitBreaker({ failureThreshold: 1, cooldownMs: 60_000 });
    const client = createHafsqlClient({ createPool: () => fake.pool, poolSize: 2, maxWaiting: 1, breaker });
    const waiting = [client.query("SELECT 1"), client.query("SELECT 2"), client.query("SELECT 3")];
    waiting.forEach((query) => query.catch(() => {}));
    await expect(client.query("SELECT 4")).rejects.toBeInstanceOf(HafsqlBusyError);
    expect(hafsqlOutageOf(new HafsqlBusyError())).toBe("busy");
    expect(client.stats()).toMatchObject({ inFlight: 3, refused: 1, refusedBy: { busy: 1, rate: 0, reserved: 0 }, abandoned: 0 });
    expect(breaker.state()).toBe("closed");
    expect(fake.pool.connect).toHaveBeenCalledTimes(3);
  });

  it("stops waiting for a connection when the caller's read is abandoned, and hands a late one straight back", async () => {
    const fake = hangingPool();
    const client = createHafsqlClient({ createPool: () => fake.pool });
    const controller = new AbortController();
    const query = withReadSignal(controller.signal, () => client.query("SELECT 1"));
    await flush();
    expect(client.stats().inFlight).toBe(1);
    controller.abort();
    await expect(query).rejects.toBeInstanceOf(HafsqlAbandonedError);
    // Still owed by the pool: counted until it arrives, then released unused.
    expect(client.stats()).toMatchObject({ inFlight: 1, abandoned: 1 });
    fake.handOut();
    await flush();
    expect(fake.released).toEqual([undefined]);
    expect(client.stats().inFlight).toBe(0);
  });

  it("still counts a connect that fails after its caller left, so a node that is down opens the breaker", async () => {
    const rejects: ((error: Error) => void)[] = [];
    const pool: HafsqlPool = { connect: () => new Promise((_, reject) => rejects.push(reject)), end: async () => {} };
    const breaker = createCircuitBreaker({ failureThreshold: BREAKER_FAILURE_THRESHOLD, cooldownMs: 60_000 });
    const client = createHafsqlClient({ createPool: () => pool, breaker });
    for (let i = 0; i < BREAKER_FAILURE_THRESHOLD; i++) {
      const controller = new AbortController();
      const query = withReadSignal(controller.signal, () => client.query("SELECT 1"));
      await flush();
      controller.abort();
      await expect(query).rejects.toBeInstanceOf(HafsqlAbandonedError);
    }
    expect(breaker.state()).toBe("closed");
    rejects.forEach((reject) => reject(new Error("timeout exceeded when trying to connect")));
    await flush();
    expect(breaker.state()).toBe("open");
    expect(client.stats().inFlight).toBe(0);
  });

  it("does not retry once the caller's read is abandoned", async () => {
    const controller = new AbortController();
    const pool: HafsqlPool = {
      connect: vi.fn(async () => Promise.reject(new Error("timeout exceeded when trying to connect"))),
      end: async () => {},
    };
    const client = createHafsqlClient({
      createPool: () => pool,
      // The budget runs out during the backoff before attempt 2.
      sleep: async () => controller.abort(),
    });
    await expect(withReadSignal(controller.signal, () => client.query("SELECT 1"))).rejects.toBeInstanceOf(HafsqlAbandonedError);
    expect(pool.connect).toHaveBeenCalledTimes(1);
  });

  it("counts a query abandoned while the node runs it as a failure, so a slow node opens the breaker", async () => {
    const breaker = createCircuitBreaker({ failureThreshold: BREAKER_FAILURE_THRESHOLD, cooldownMs: 60_000 });
    const statements: ((value: { rows: [] }) => void)[] = [];
    const connection: HafsqlConnection = {
      query: ({ text }) => (text.startsWith("BEGIN") || text === "ROLLBACK" || text === "COMMIT" ? Promise.resolve({ rows: [] }) : new Promise((resolve) => statements.push(resolve))),
      release: () => {},
    };
    const client = createHafsqlClient({ createPool: () => ({ connect: async () => connection, end: async () => {} }), breaker });
    for (let i = 0; i < BREAKER_FAILURE_THRESHOLD; i++) {
      const controller = new AbortController();
      void withReadSignal(controller.signal, () => client.query("SELECT slow")).catch(() => {});
      await flush();
      controller.abort();
    }
    expect(breaker.state()).toBe("open");
    await expect(client.query("SELECT 1")).rejects.toBeInstanceOf(HafsqlUnavailableError);
  });

  it("counts a statement timeout as a failure (not retried)", async () => {
    const breaker = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 });
    const timeout = Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" });
    const connection: HafsqlConnection = {
      query: async ({ text }) => {
        if (text.startsWith("BEGIN") || text === "ROLLBACK") return { rows: [] };
        throw timeout;
      },
      release: () => {},
    };
    const connect = vi.fn(async () => connection);
    const client = createHafsqlClient({ createPool: () => ({ connect, end: async () => {} }), breaker });
    await expect(client.query("SELECT 1")).rejects.toBe(timeout);
    await expect(client.query("SELECT 1")).rejects.toBe(timeout);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(breaker.state()).toBe("open");
  });
});

describe("readWithFallback outage bounds", () => {
  const log = { info: vi.fn(), error: vi.fn() };

  it("aborts the primary's read signal when the budget runs out", async () => {
    vi.useFakeTimers();
    let seen: AbortSignal | undefined;
    const { currentReadSignal } = await import("@/server/read-signal");
    const reader = createFallbackReader({ forced: false, log });
    const result = reader.read({
      name: "test.read",
      budget: "lookup",
      primary: () => {
        seen = currentReadSignal();
        return new Promise<string>(() => {});
      },
      fallback: async () => "from-rpc",
    });
    await vi.advanceTimersByTimeAsync(FALLBACK_BUDGET_MS.lookup);
    await expect(result).resolves.toMatchObject({ value: "from-rpc", reason: "budget" });
    expect(seen?.aborted).toBe(true);
  });

  it("gives up on a fallback that does not answer by the deadline and throws the primary's error", async () => {
    vi.useFakeTimers();
    const reader = createFallbackReader({ forced: false, log });
    const primaryError = new HafsqlUnavailableError();
    const result = reader.read({ name: "test.read", budget: "lookup", primary: () => Promise.reject(primaryError), fallback: () => new Promise<string>(() => {}) });
    result.catch(() => {});
    await vi.advanceTimersByTimeAsync(FALLBACK_DEADLINE_MS - 1);
    let settled = false;
    void result.finally(() => (settled = true)).catch(() => {});
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toBe(primaryError);
  });

  it("writes one line per read and reason per interval, then says how many were left out", async () => {
    let time = 0;
    const lines: string[] = [];
    const reader = createFallbackReader({ forced: false, log: { info: (line) => lines.push(line), error: (line) => lines.push(line) }, now: () => time });
    const request = { name: "test.read", budget: "lookup" as const, primary: () => Promise.reject(new HafsqlUnavailableError()), fallback: async () => "x" };
    for (let i = 0; i < 100; i++) await reader.read(request);
    expect(lines).toHaveLength(1);
    time += FALLBACK_LOG_INTERVAL_MS;
    await reader.read(request);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("and 99 more like it");
    expect(reader.stats().total).toBe(101);
  });
});

describe("a hung HafSQL under a load of distinct reads", () => {
  it("keeps the queries in flight bounded and answers every read from the fallback within budget + deadline", async () => {
    vi.useFakeTimers();
    const fake = hangingPool();
    const client = createHafsqlClient({ createPool: () => fake.pool });
    const reader = createFallbackReader({ forced: false, log: { info: () => {}, error: () => {} } });
    let maxInFlight = 0;
    const reads: Promise<unknown>[] = [];
    // 10 page loads a second for 60 s, each with two reads of its own keys.
    for (let tick = 0; tick < 600; tick++) {
      for (const name of ["content.byKeys", "comment.thread"]) {
        reads.push(reader.read({ name, budget: "lookup", primary: () => client.query("SELECT $1", [`key-${tick}`]), fallback: async () => [{ key: `rpc-${tick}` }] }));
      }
      await vi.advanceTimersByTimeAsync(100);
      maxInFlight = Math.max(maxInFlight, client.stats().inFlight);
    }
    await vi.advanceTimersByTimeAsync(FALLBACK_BUDGET_MS.lookup + FALLBACK_DEADLINE_MS);
    const results = await Promise.allSettled(reads);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(maxInFlight).toBeLessThanOrEqual(HAFSQL_POOL_SIZE + HAFSQL_MAX_WAITING);
    // Every read beyond the bound was refused at once, not queued.
    expect(fake.pool.connect).toHaveBeenCalledTimes(HAFSQL_POOL_SIZE + HAFSQL_MAX_WAITING);
    expect(client.stats().refused).toBeGreaterThan(1_000);
  });
});

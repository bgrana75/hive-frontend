import { describe, expect, it, vi } from "vitest";

import { createCircuitBreaker } from "@/server/circuit-breaker";

import {
  BREAKER_COOLDOWN_MS,
  BREAKER_FAILURE_THRESHOLD,
  createHafsqlClient,
  RETRY_BACKOFF_MS,
  type HafsqlConnection,
  type HafsqlPool,
} from "./client";
import { HafsqlConfigError, HafsqlUnavailableError } from "./errors";

type Outcome = { rows: Record<string, unknown>[] } | Error;

const pgError = (message: string, code?: string) => Object.assign(new Error(message), { code });
const connReset = () => pgError("read ECONNRESET", "ECONNRESET");

/**
 * A fake pool. Each connect() takes the next outcome: an Error thrown by connect, or the result of
 * the user query (an Error is thrown by the query instead).
 */
function fakePool(outcomes: (Outcome | { connectError: Error })[]) {
  const statements: string[] = [];
  const releases: (Error | boolean | undefined)[] = [];
  let connects = 0;

  const pool: HafsqlPool = {
    connect: vi.fn(async () => {
      const outcome = outcomes[Math.min(connects++, outcomes.length - 1)];
      if ("connectError" in outcome) throw outcome.connectError;
      const connection: HafsqlConnection = {
        query: async ({ text }) => {
          statements.push(text);
          if (text.startsWith("BEGIN") || text === "COMMIT" || text === "ROLLBACK") {
            return { rows: [] };
          }
          if (outcome instanceof Error) throw outcome;
          return outcome;
        },
        release: (error) => releases.push(error),
      };
      return connection;
    }),
    end: vi.fn(async () => {}),
  };
  return { pool, statements, releases, connects: () => connects };
}

function setup(outcomes: Parameters<typeof fakePool>[0]) {
  let time = 0;
  const now = () => time;
  const fake = fakePool(outcomes);
  const sleeps: number[] = [];
  const createPool = vi.fn(() => fake.pool);
  const client = createHafsqlClient({
    createPool,
    now,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
    breaker: createCircuitBreaker({
      failureThreshold: BREAKER_FAILURE_THRESHOLD,
      cooldownMs: BREAKER_COOLDOWN_MS,
      now,
    }),
  });
  return { client, fake, sleeps, createPool, advance: (ms: number) => (time += ms) };
}

describe("hafsql client", () => {
  it("runs the query in a read-only transaction with a local statement timeout", async () => {
    const { client, fake } = setup([{ rows: [{ n: 1 }] }]);

    await expect(client.query("SELECT $1::int AS n", [1], { timeoutMs: 4_321 })).resolves.toEqual([
      { n: 1 },
    ]);
    expect(fake.statements).toEqual([
      "BEGIN READ ONLY; SET LOCAL statement_timeout = 4321",
      "SELECT $1::int AS n",
      "COMMIT",
    ]);
    expect(fake.releases).toEqual([undefined]);
  });

  it("still returns the rows if COMMIT fails, and destroys that connection", async () => {
    const { client, fake } = setup([{ rows: [] }]);
    const original = fake.pool.connect;
    fake.pool.connect = async () => {
      const connection = await original();
      return {
        ...connection,
        query: async (config) => {
          if (config.text === "COMMIT") throw connReset();
          return connection.query(config);
        },
      };
    };
    await expect(client.query("SELECT 1")).resolves.toEqual([]);
    expect(fake.releases[0]).toBeInstanceOf(Error);
  });

  it("returns the rows without waiting for COMMIT, and releases the connection once it ends", async () => {
    const { client, fake } = setup([{ rows: [{ n: 1 }] }]);
    let endCommit: () => void = () => {};
    const original = fake.pool.connect;
    fake.pool.connect = async () => {
      const connection = await original();
      return {
        ...connection,
        query: async (config) => {
          if (config.text === "COMMIT") await new Promise<void>((resolve) => (endCommit = resolve));
          return connection.query(config);
        },
      };
    };
    await expect(client.query("SELECT 1 AS n")).resolves.toEqual([{ n: 1 }]);
    expect(fake.releases).toEqual([]);
    endCommit();
    await vi.waitFor(() => expect(fake.releases).toEqual([undefined]));
  });

  it("creates the pool lazily and reports missing config on first query", async () => {
    const createPool = vi.fn((): HafsqlPool => {
      throw new HafsqlConfigError(["HAFSQL_HOST", "HAFSQL_USER"]);
    });
    const client = createHafsqlClient({ createPool });
    expect(createPool).not.toHaveBeenCalled();

    await expect(client.query("SELECT 1")).rejects.toThrow(
      "HafSQL is not configured: set HAFSQL_HOST, HAFSQL_USER",
    );
  });

  it("rejects a timeout that is not a positive integer before touching the pool", async () => {
    const { client, createPool } = setup([{ rows: [] }]);
    await expect(client.query("SELECT 1", [], { timeoutMs: 1.5 })).rejects.toThrow(RangeError);
    await expect(client.query("SELECT 1", [], { timeoutMs: 0 })).rejects.toThrow(RangeError);
    expect(createPool).not.toHaveBeenCalled();
  });

  it("retries transient errors with a growing backoff, then succeeds", async () => {
    const { client, fake, sleeps } = setup([
      { connectError: connReset() },
      pgError("Connection terminated unexpectedly"),
      { rows: [{ ok: true }] },
    ]);

    await expect(client.query("SELECT true AS ok")).resolves.toEqual([{ ok: true }]);
    expect(fake.connects()).toBe(3);
    expect(sleeps).toEqual([RETRY_BACKOFF_MS, 2 * RETRY_BACKOFF_MS]);
    // The connection that broke mid-query is destroyed, not returned to the pool.
    expect(fake.releases[0]).toBeInstanceOf(Error);
    expect(fake.statements).not.toContain("ROLLBACK");
  });

  it("gives up after maxAttempts and throws the last error", async () => {
    const { client, fake } = setup([{ connectError: connReset() }]);
    await expect(client.query("SELECT 1", [], { maxAttempts: 2 })).rejects.toThrow("ECONNRESET");
    expect(fake.connects()).toBe(2);
  });

  it("does not retry query errors, and rolls back on a healthy connection", async () => {
    const { client, fake, sleeps } = setup([pgError("syntax error at or near", "42601")]);

    await expect(client.query("SELEC 1")).rejects.toThrow("syntax error");
    expect(fake.connects()).toBe(1);
    expect(sleeps).toEqual([]);
    expect(fake.statements.at(-1)).toBe("ROLLBACK");
    expect(fake.releases).toEqual([undefined]);
  });

  it("does not retry a statement timeout", async () => {
    const { client, fake } = setup([
      pgError("canceling statement due to statement timeout", "57014"),
    ]);
    await expect(client.query("SELECT 1")).rejects.toThrow("statement timeout");
    expect(fake.connects()).toBe(1);
  });

  it("fails fast on max_client_conn and opens the circuit at once", async () => {
    const { client, fake } = setup([
      { connectError: pgError("no more connections allowed (max_client_conn)", "08P01") },
      { rows: [] },
    ]);

    await expect(client.query("SELECT 1")).rejects.toThrow("max_client_conn");
    expect(fake.connects()).toBe(1);
    await expect(client.query("SELECT 1")).rejects.toThrow(HafsqlUnavailableError);
    expect(fake.connects()).toBe(1);
  });

  it("opens the circuit after repeated transient failures, then recovers after the cooldown", async () => {
    const { client, fake, advance } = setup([
      ...Array.from({ length: BREAKER_FAILURE_THRESHOLD }, () => ({ connectError: connReset() })),
      { rows: [{ ok: true }] },
    ]);

    await expect(client.query("SELECT 1", [], { maxAttempts: 3 })).rejects.toThrow("ECONNRESET");
    await expect(client.query("SELECT 1", [], { maxAttempts: 2 })).rejects.toThrow("ECONNRESET");
    expect(fake.connects()).toBe(BREAKER_FAILURE_THRESHOLD);

    // Open: fail fast without touching the pool.
    await expect(client.query("SELECT 1")).rejects.toThrow(HafsqlUnavailableError);
    expect(fake.connects()).toBe(BREAKER_FAILURE_THRESHOLD);

    advance(BREAKER_COOLDOWN_MS);
    await expect(client.query("SELECT true AS ok")).resolves.toEqual([{ ok: true }]);
  });

  it("end() closes the pool and a later query opens a new one", async () => {
    const { client, fake, createPool } = setup([{ rows: [] }]);
    await client.query("SELECT 1");
    await client.end();
    expect(fake.pool.end).toHaveBeenCalledOnce();
    await client.query("SELECT 1");
    expect(createPool).toHaveBeenCalledTimes(2);
  });
});

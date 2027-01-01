import { afterEach, describe, expect, it, vi } from "vitest";

import { HafsqlConfigError, HafsqlUnavailableError, hafsqlOutageOf } from "./errors";
import { createFallbackReader, FALLBACK_BUDGET_MS, type FallbackRead } from "./fallback";

/** The one fallback rule: only availability failures (and a slow primary) reach the Hive API. */

const log = { info: vi.fn(), error: vi.fn() };
const reader = (forced = false) => createFallbackReader({ forced, log, now: () => Date.parse("2026-12-23T12:00:00Z") });

const read = (primary: () => Promise<string | null>, fallback: () => Promise<string | null> = async () => "from-rpc", extra: Partial<FallbackRead<string | null>> = {}) => ({
  name: "test.read",
  budget: "lookup" as const,
  primary: vi.fn(primary),
  fallback: vi.fn(fallback),
  ...extra,
});

const pgError = (code: string, message = "boom") => Object.assign(new Error(message), { code });

afterEach(() => {
  vi.useRealTimers();
  log.info.mockClear();
  log.error.mockClear();
});

describe("hafsqlOutageOf", () => {
  it("names availability failures and nothing else", () => {
    expect(hafsqlOutageOf(new HafsqlUnavailableError())).toBe("breaker-open");
    expect(hafsqlOutageOf(new HafsqlConfigError(["HAFSQL_HOST"]))).toBe("not-configured");
    expect(hafsqlOutageOf(pgError("57014", "canceling statement due to statement timeout"))).toBe("timeout");
    expect(hafsqlOutageOf(pgError("ECONNREFUSED"))).toBe("unavailable");
    expect(hafsqlOutageOf(pgError("08006"))).toBe("unavailable");
    expect(hafsqlOutageOf(pgError("53300"))).toBe("unavailable");
    expect(hafsqlOutageOf(new Error("Connection terminated unexpectedly"))).toBe("unavailable");
    // Wrong SQL, wrong data, a bug: never a reason to fall back.
    expect(hafsqlOutageOf(pgError("42P01", 'relation "x" does not exist'))).toBeNull();
    expect(hafsqlOutageOf(pgError("22P02"))).toBeNull();
    expect(hafsqlOutageOf(new TypeError("cannot read properties of undefined"))).toBeNull();
  });
});

describe("createFallbackReader", () => {
  it("returns the primary's answer and never calls the fallback when HafSQL answers", async () => {
    const request = read(async () => "from-hafsql");
    expect(await reader().read(request)).toEqual({ value: "from-hafsql", source: "primary" });
    expect(request.fallback).not.toHaveBeenCalled();
  });

  it.each([
    ["breaker open", new HafsqlUnavailableError(), "breaker-open"],
    ["not configured", new HafsqlConfigError(["HAFSQL_HOST"]), "not-configured"],
    ["statement timeout", pgError("57014"), "timeout"],
    ["connection refused", pgError("ECONNREFUSED"), "unavailable"],
  ])("falls back when HafSQL is unavailable (%s), counts and logs it", async (_, error, reason) => {
    const fallbacks = reader();
    const request = read(async () => Promise.reject(error));
    expect(await fallbacks.read(request)).toEqual({ value: "from-rpc", source: "fallback", reason });
    expect(fallbacks.stats()).toEqual({
      forced: false,
      total: 1,
      lastAt: "2026-12-23T12:00:00.000Z",
      reads: { "test.read": { count: 1, lastAt: "2026-12-23T12:00:00.000Z", lastReason: reason } },
      byReason: { [reason]: 1 },
    });
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining(`test.read: HafSQL ${reason}`));
  });

  it("falls back when the primary does not answer within its budget", async () => {
    vi.useFakeTimers();
    const request = read(() => new Promise<string>(() => {}));
    const result = reader().read(request);
    await vi.advanceTimersByTimeAsync(FALLBACK_BUDGET_MS.lookup - 1);
    expect(request.fallback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual({ value: "from-rpc", source: "fallback", reason: "budget" });
  });

  it("a late primary failure after the budget is dropped, not unhandled", async () => {
    vi.useFakeTimers();
    let fail: (error: Error) => void = () => {};
    const request = read(() => new Promise<string>((_, reject) => (fail = reject)));
    const result = reader().read(request);
    await vi.advanceTimersByTimeAsync(FALLBACK_BUDGET_MS.lookup);
    expect((await result).source).toBe("fallback");
    fail(new Error("late"));
  });

  it("rethrows a non-availability error as it is, without asking the fallback", async () => {
    const bug = pgError("42703", 'column "nope" does not exist');
    const request = read(async () => Promise.reject(bug));
    await expect(reader().read(request)).rejects.toBe(bug);
    expect(request.fallback).not.toHaveBeenCalled();
  });

  it("throws the primary's error when the fallback fails too (the caller keeps its error state)", async () => {
    const outage = new HafsqlUnavailableError();
    const request = read(
      async () => Promise.reject(outage),
      async () => Promise.reject(new Error("no node answered")),
    );
    await expect(reader().read(request)).rejects.toBe(outage);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining("the Hive API failed too"));
  });

  it("with isMiss, asks the fallback when HafSQL does not have the item yet, and keeps the miss when it has nothing either", async () => {
    const isMiss = (value: string | null) => value === null;
    const fresh = read(async () => null, async () => "just-published", { isMiss });
    expect(await reader().read(fresh)).toEqual({ value: "just-published", source: "fallback", reason: "miss" });

    const unknown = read(async () => null, async () => null, { isMiss });
    // Both sources agree it does not exist: what a 404 status needs (src/domain/existence).
    expect(await reader().read(unknown)).toEqual({ value: null, source: "primary", missConfirmed: true });

    // The Hive API could not answer: the miss stands, but it is not confirmed.
    const nodeDown = read(async () => null, async () => Promise.reject(new Error("down")), { isMiss });
    expect(await reader().read(nodeDown)).toEqual({ value: null, source: "primary" });
  });

  it("forced (HAFSQL_FORCE_FALLBACK) skips HafSQL entirely", async () => {
    const fallbacks = reader(true);
    const request = read(async () => "from-hafsql");
    expect(await fallbacks.read(request)).toEqual({ value: "from-rpc", source: "fallback", reason: "forced" });
    expect(request.primary).not.toHaveBeenCalled();
    expect(fallbacks.stats().forced).toBe(true);
  });
});

import "server-only";

import { connection } from "next/server";
import { z } from "zod";

import { getDb, isDbConfigured } from "@/server/db";
import { HafsqlConfigError, hafsql, fallbackReader } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import { isFallbackActive, overallStatus, type GatewayHealth, type SystemHealth } from "./system";

/** Each check is bounded so the endpoint answers quickly even when a dependency hangs. */
const CHECK_TIMEOUT_MS = 5_000;

const NOT_CONFIGURED: GatewayHealth = { status: "not-configured", latencyMs: null };

/**
 * Times `check`, giving up after CHECK_TIMEOUT_MS. A rejection or a timeout is "failing", unless
 * `isNotConfigured` says the error is a missing setting.
 */
async function measure(
  check: (signal: AbortSignal) => Promise<unknown>,
  isNotConfigured: (error: unknown) => boolean = () => false,
): Promise<GatewayHealth> {
  const deadline = AbortSignal.timeout(CHECK_TIMEOUT_MS);
  const timedOut = new Promise<never>((_, reject) => {
    deadline.addEventListener("abort", () => reject(deadline.reason), { once: true });
  });
  timedOut.catch(() => {});
  const start = performance.now();
  try {
    await Promise.race([check(deadline), timedOut]);
    return { status: "ok", latencyMs: Math.round(performance.now() - start) };
  } catch (error) {
    if (isNotConfigured(error)) return NOT_CONFIGURED;
    return { status: "failing", latencyMs: Math.round(performance.now() - start) };
  }
}

/** Latest block: primary-key lookup, the cheapest real query on HafSQL. One attempt, no retry. */
const checkHafsql = () =>
  measure(
    () =>
      hafsql.query(
        "SELECT block_num FROM hafsql.dynamic_global_properties ORDER BY block_num DESC LIMIT 1",
        [],
        { timeoutMs: CHECK_TIMEOUT_MS, maxAttempts: 1 },
      ),
    (error) => error instanceof HafsqlConfigError,
  );

const checkHiveRpc = () =>
  measure((signal) =>
    hiveRpc.call(
      "condenser_api.get_dynamic_global_properties",
      [],
      z.object({ head_block_number: z.number() }),
      { signal },
    ),
  );

const checkDatabase = () =>
  isDbConfigured() ? measure(() => getDb().$queryRaw`SELECT 1`) : Promise.resolve(NOT_CONFIGURED);

/**
 * Health of every gateway, checked live on each call. Never cached: it waits for a real request
 * (`connection()`), so it is not prerendered at build time even when no check does any I/O.
 */
export async function getSystemHealth(): Promise<SystemHealth> {
  await connection();
  const [hafsqlHealth, hiveRpcHealth, databaseHealth] = await Promise.all([
    checkHafsql(),
    checkHiveRpc(),
    checkDatabase(),
  ]);
  const gateways = { hafsql: hafsqlHealth, hiveRpc: hiveRpcHealth, database: databaseHealth };
  const stats = fallbackReader.stats();
  return {
    status: overallStatus(gateways),
    checkedAt: new Date().toISOString(),
    gateways,
    fallback: { ...stats, active: stats.forced || isFallbackActive(stats.lastAt, Date.now()) },
  };
}

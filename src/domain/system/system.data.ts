import "server-only";

import { connection } from "next/server";
import { z } from "zod";

import { env } from "@/config/env";
import { getCreationHealth } from "@/domain/account-creation/account-creation.data";
import { getDb, isDbConfigured } from "@/server/db";
import { readIngestSourceHealth, readHafsqlHeads } from "@/domain/ingest/ingest-source.data";
import type { IngestSourceHealth } from "@/domain/ingest/ingest-source";
import { cspReportStats } from "@/domain/security/csp-report.data";
import { admissionStats } from "@/server/admission";
import { HafsqlConfigError, fallbackReader, hafsql } from "@/server/hafsql";
import { refusalLog } from "@/server/refusal";
import { chainReadStats, pageServeStats } from "@/server/request-access";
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

/** The newest block each check saw, for the ingest's lag (null when the check failed). */
interface Heads {
  hafsql: number | null;
  hafsqlNewestCommentAt: Date | null;
  chainLib: number | null;
}

/** Latest block: primary-key lookup, the cheapest real query on HafSQL (the ingest's probe). One attempt, no retry. */
const checkHafsql = (heads: Heads) =>
  measure(
    async () => {
      const read = await readHafsqlHeads();
      heads.hafsql = read.head;
      heads.hafsqlNewestCommentAt = read.newestCommentAt;
    },
    (error) => error instanceof HafsqlConfigError,
  );

const checkHiveRpc = (heads: Heads) =>
  measure(async (signal) => {
    const props = await hiveRpc.call(
      "condenser_api.get_dynamic_global_properties",
      [],
      z.object({ head_block_number: z.number(), last_irreversible_block_num: z.number() }),
      { signal },
    );
    heads.chainLib = props.last_irreversible_block_num;
  });

/** The ingest's source and lag, from its state rows; null without a database or when the read fails. */
async function ingestHealth(heads: Heads): Promise<IngestSourceHealth | null> {
  if (!isDbConfigured()) return null;
  try {
    return await readIngestSourceHealth({ chainLib: heads.chainLib, hafsqlHead: heads.hafsql, hafsqlNewestCommentAt: heads.hafsqlNewestCommentAt });
  } catch {
    return null;
  }
}

const checkDatabase = () =>
  isDbConfigured() ? measure(() => getDb().$queryRaw`SELECT 1`) : Promise.resolve(NOT_CONFIGURED);

/**
 * Health of every gateway, checked live on each call. Never cached: it waits for a real request
 * (`connection()`), so it is not prerendered at build time even when no check does any I/O.
 */
export async function getSystemHealth(): Promise<SystemHealth> {
  await connection();
  const heads: Heads = { hafsql: null, hafsqlNewestCommentAt: null, chainLib: null };
  const [hafsqlHealth, hiveRpcHealth, databaseHealth, accountCreation] = await Promise.all([
    checkHafsql(heads),
    checkHiveRpc(heads),
    checkDatabase(),
    getCreationHealth().catch(() => ({ enabled: false, tokens: null })),
  ]);
  const gateways = { hafsql: hafsqlHealth, hiveRpc: hiveRpcHealth, database: databaseHealth };
  const stats = fallbackReader.stats();
  const ingest = await ingestHealth(heads);
  return {
    status: overallStatus(gateways, ingest),
    checkedAt: new Date().toISOString(),
    gateways,
    fallback: { ...stats, active: stats.forced || isFallbackActive(stats.lastAt, Date.now()), ingest },
    load: { admission: admissionStats(), hafsql: hafsql.stats(), hiveRpc: hiveRpc.stats(), refusedReads: refusalLog.stats() },
    csp: { mode: env.CSP_MODE, reports: cspReportStats() },
    accountCreation,
    browserReads: { enabled: env.BROWSER_CHAIN_READS, pages: pageServeStats(), serverChainReads: chainReadStats() },
  };
}

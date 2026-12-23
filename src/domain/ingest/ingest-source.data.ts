import "server-only";

import { env } from "@/config/env";
import { getDb } from "@/server/db";
import { hafsql, hafsqlOutageOf } from "@/server/hafsql";

import { readChainHead } from "./chain-blocks.data";
import {
  CHAIN_ACTIVE_WINDOW_MS,
  decideIngestSource,
  mirrorLag,
  type ChainHead,
  type HafsqlOutageReason,
  type IngestSourceHealth,
  type SourceDecision,
  type SourceInputs,
} from "./ingest-source";

/**
 * The ingest's source for one pass (docs/INGEST.md §8): probes HafSQL's head and the chain's,
 * and applies `decideIngestSource`. Also the hand-back to HafSQL and the status /api/health shows.
 * INGEST_FORCE_FALLBACK is read here, once, through src/config/env.ts.
 */

const PROBE_TIMEOUT_MS = 5_000;

/** HafSQL's newest block: the primary-key lookup /api/health uses. One attempt. */
const HAFSQL_HEAD_SQL = "SELECT block_num FROM hafsql.dynamic_global_properties ORDER BY block_num DESC LIMIT 1";

export async function readHafsqlHead(): Promise<number | null> {
  const [row] = await hafsql.query<{ block_num: number | string }>(HAFSQL_HEAD_SQL, [], { timeoutMs: PROBE_TIMEOUT_MS, maxAttempts: 1 });
  return row ? Number(row.block_num) : null;
}

/** Why HafSQL could not answer, by the request-time fallback's one classification; null for any other error. */
export const hafsqlOutageReason = (error: unknown): HafsqlOutageReason | null => hafsqlOutageOf(error);

async function probeHafsql(): Promise<SourceInputs["hafsql"]> {
  try {
    const head = await readHafsqlHead();
    return head === null ? { failed: true } : { head };
  } catch (error) {
    const outage = hafsqlOutageReason(error);
    return outage ? { outage } : { failed: true };
  }
}

export interface PassSource extends SourceDecision {
  /** The chain's last irreversible block; null when no node answered. */
  head: ChainHead | null;
  /** The previous pass ran on the chain (the chain cursor is set). */
  wasOnChain: boolean;
}

/** Decides where this pass reads from. Never throws for an unreachable source: that is an input. */
export async function decidePassSource(): Promise<PassSource> {
  const state = await getDb().ingestState.findUnique({ where: { stream: "chain" }, select: { cursor: true } });
  const wasOnChain = state?.cursor != null;
  const [hafsqlProbe, head] = await Promise.all([
    env.INGEST_FORCE_FALLBACK ? Promise.resolve<SourceInputs["hafsql"]>({ failed: true }) : probeHafsql(),
    readChainHead().catch(() => null),
  ]);
  const decision = decideIngestSource({
    forced: env.INGEST_FORCE_FALLBACK,
    onChain: wasOnChain,
    hafsql: hafsqlProbe,
    chainLib: head?.lib ?? null,
  });
  return { ...decision, head, wasOnChain };
}

/**
 * Back on HafSQL after its content stream caught up: clears the chain cursor, so the next switch
 * starts again from the mirror's newest item. HafSQL's own cursors never moved during the
 * fallback, so it has re-read everything since; nothing is skipped.
 */
export async function endChainFallback(): Promise<void> {
  await getDb().ingestState.updateMany({ where: { stream: "chain" }, data: { cursor: null } });
}

/** Reads the ingest's state rows; the heads come from the health checks that already read them. */
export async function readIngestSourceHealth({ chainLib, hafsqlHead }: { chainLib: number | null; hafsqlHead: number | null }, now = Date.now()): Promise<IngestSourceHealth> {
  const rows = await getDb().ingestState.findMany({
    where: { stream: { in: ["chain", "content"] } },
    select: { stream: true, cursor: true, completedAt: true, updatedAt: true },
  });
  const chain = rows.find(({ stream }) => stream === "chain");
  const onChain = chain?.cursor != null && now - chain.updatedAt.getTime() < CHAIN_ACTIVE_WINDOW_MS;
  const lag = mirrorLag(chainLib, onChain ? Number(chain.cursor) : hafsqlHead);
  const caughtUp = rows.map(({ completedAt }) => completedAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
  return {
    source: onChain ? "chain" : "hafsql",
    chainRunAt: chain?.cursor != null ? chain.updatedAt.toISOString() : null,
    behindBlocks: lag?.blocks ?? null,
    behindSeconds: lag?.seconds ?? null,
    caughtUpAt: caughtUp > 0 ? new Date(caughtUp).toISOString() : null,
  };
}

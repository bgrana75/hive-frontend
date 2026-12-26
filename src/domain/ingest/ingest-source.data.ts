import "server-only";

import { env } from "@/config/env";
import { getDb } from "@/server/db";
import { hafsql, hafsqlOutageOf } from "@/server/hafsql";

import { newestMirroredAt } from "@/domain/content/content.data";

import { readChainHead } from "./chain-blocks.data";
import {
  CHAIN_ACTIVE_WINDOW_MS,
  decideIngestSource,
  isMirrorStale,
  mirrorLag,
  staleMirrorAlarm,
  type ChainHead,
  type HafsqlOutageReason,
  type IngestSourceHealth,
  type SourceDecision,
  type SourceInputs,
} from "./ingest-source";

/**
 * The ingest's source for one pass (docs/INGEST.md §9): probes HafSQL's head and the chain's,
 * and applies `decideIngestSource`. Also the hand-back to HafSQL and the status /api/health shows.
 * INGEST_FORCE_FALLBACK is read here, once, through src/config/env.ts.
 */

const PROBE_TIMEOUT_MS = 5_000;

/**
 * HafSQL's newest block, and the creation time of the newest row of the comments table the content
 * stream reads: two primary-key lookups in one round trip, one attempt. Blocks alone are not
 * enough: on 2026-12-26 the node's blocks were current while the content stream found nothing.
 */
const HAFSQL_HEADS_SQL = `SELECT
  (SELECT block_num FROM hafsql.dynamic_global_properties ORDER BY block_num DESC LIMIT 1) AS block_num,
  (SELECT created FROM hafsql.comments_table ORDER BY id DESC LIMIT 1) AS newest_comment_at`;

export interface HafsqlHeads {
  head: number | null;
  newestCommentAt: Date | null;
}

export async function readHafsqlHeads(): Promise<HafsqlHeads> {
  const [row] = await hafsql.query<{ block_num: number | string | null; newest_comment_at: Date | null }>(HAFSQL_HEADS_SQL, [], {
    timeoutMs: PROBE_TIMEOUT_MS,
    maxAttempts: 1,
  });
  return { head: row?.block_num == null ? null : Number(row.block_num), newestCommentAt: row?.newest_comment_at ?? null };
}

/** Why HafSQL could not answer, by the request-time fallback's one classification; null for any other error. */
export const hafsqlOutageReason = (error: unknown): HafsqlOutageReason | null => hafsqlOutageOf(error);

async function probeHafsql(): Promise<SourceInputs["hafsql"]> {
  try {
    const { head, newestCommentAt } = await readHafsqlHeads();
    return head === null ? { failed: true } : { head, newestCommentAt };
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
    chain: head,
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

/** The stale-mirror alarm line for this pass (`staleMirrorAlarm`), from the mirror's newest item; null when fresh. */
export async function readStaleMirrorAlarm(now = Date.now()): Promise<string | null> {
  return staleMirrorAlarm(await newestMirroredAt(), now);
}

/** Reads the ingest's state rows and the mirror's newest item; the heads come from the health checks that already read them. */
export async function readIngestSourceHealth(
  { chainLib, hafsqlHead, hafsqlNewestCommentAt = null }: { chainLib: number | null; hafsqlHead: number | null; hafsqlNewestCommentAt?: Date | null },
  now = Date.now(),
): Promise<IngestSourceHealth> {
  const [rows, newest] = await Promise.all([
    getDb().ingestState.findMany({
      where: { stream: { in: ["chain", "content"] } },
      select: { stream: true, cursor: true, completedAt: true, updatedAt: true },
    }),
    newestMirroredAt(),
  ]);
  const chain = rows.find(({ stream }) => stream === "chain");
  const onChain = chain?.cursor != null && now - chain.updatedAt.getTime() < CHAIN_ACTIVE_WINDOW_MS;
  const lag = mirrorLag(chainLib, onChain ? Number(chain.cursor) : hafsqlHead);
  const caughtUp = rows.map(({ completedAt }) => completedAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
  const ageSeconds = (at: Date | null) => (at === null ? null : Math.max(0, Math.round((now - at.getTime()) / 1000)));
  const newestContentAgeSeconds = ageSeconds(newest);
  return {
    source: onChain ? "chain" : "hafsql",
    chainRunAt: chain?.cursor != null ? chain.updatedAt.toISOString() : null,
    behindBlocks: lag?.blocks ?? null,
    behindSeconds: lag?.seconds ?? null,
    caughtUpAt: caughtUp > 0 ? new Date(caughtUp).toISOString() : null,
    newestContentAt: newest?.toISOString() ?? null,
    newestContentAgeSeconds,
    hafsqlCommentsAgeSeconds: ageSeconds(hafsqlNewestCommentAt),
    contentStale: isMirrorStale(newestContentAgeSeconds),
  };
}

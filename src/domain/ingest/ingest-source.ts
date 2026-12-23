/**
 * Where the ingest reads the chain from on one pass: HafSQL (normal) or Hive API nodes (the
 * fallback), and how the block cursor of the fallback is placed (docs/INGEST.md §9). Pure.
 *
 * The rule: HafSQL while it answers and is close to the chain head; the chain (block_api +
 * bridge) when HafSQL is down (`hafsqlOutageOf`, the same classification the request-time fallback
 * uses) or has fallen STALE_BLOCKS behind the last irreversible block. Back to HafSQL only once it
 * is within RECOVER_BLOCKS again, so a HafSQL hovering around the threshold does not flip the source
 * every 30 seconds (each switch costs an overlap re-read).
 */

/** Hive produces one block every 3 seconds. */
export const BLOCK_SECONDS = 3;

/**
 * HafSQL this far behind the chain's last irreversible block (100 blocks = 5 minutes) puts the
 * ingest on the chain. It normally trails by a few blocks; 5 minutes is what the mirror used to
 * lag at worst with only the 5-minute full pass, so a HafSQL slower than that makes feeds staler
 * than they have ever been, while short hiccups of a minute or two do not switch.
 */
export const STALE_BLOCKS = 100;
/** On the chain, HafSQL must be back within this (1 minute) before the ingest returns to it. */
export const RECOVER_BLOCKS = 20;
/**
 * The block source starts this far (10 minutes) before the mirror's newest post or snap, so a
 * switch never skips content HafSQL had not yet handed over; re-reading is harmless (upserts by key).
 */
export const HANDOVER_OVERLAP_BLOCKS = 200;
/**
 * At most this far back (24 hours) does the block source catch up. Older gaps are left to HafSQL,
 * whose own cursors never move during a fallback and so re-read everything once it is back.
 */
export const MAX_CATCHUP_BLOCKS = 28_800;
/** Blocks per block_api.get_block_range call: ~9 kB a block, so ~450 kB an answer (2026-12-23). */
export const BLOCKS_PER_CALL = 50;
/**
 * Blocks one run of the block source reads at most (10 minutes of chain): 4 calls. A 30-second
 * light pass thus catches up 20 times faster than the chain moves, and never overruns.
 */
export const MAX_BLOCKS_PER_RUN = 200;
/**
 * Hive API calls (bridge.get_post, mostly) one run of the block source may make besides the block
 * reads; the range is cut at the block where they run out, and the rest is read next run.
 */
export const MAX_POST_CALLS_PER_RUN = 60;
/** A run stops starting new block batches after this long. */
export const CHAIN_RUN_BUDGET_MS = 15_000;
/**
 * A post or snap seen in a block this recent (5 minutes) that the node's hivemind does not have yet
 * holds the cursor before its block: hivemind trails the chain by a few blocks. Older misses are
 * counted and skipped (deleted since, or a node far behind; HafSQL fills them later).
 */
export const HIVEMIND_HOLD_BLOCKS = 100;
/**
 * The full pass's refresh on the chain re-reads (bridge.get_post each) the newest items and a
 * rotating slice of the rest of the refresh window, instead of every item (13,000 calls would be
 * too much for shared public nodes): 100 calls every 5 minutes, a full rotation in about 11 hours.
 */
export const CHAIN_REFRESH_NEWEST = 40;
export const CHAIN_REFRESH_ROTATING = 60;
/** The chain cursor written within this long marks the ingest as running on the chain (health). */
export const CHAIN_ACTIVE_WINDOW_MS = 10 * 60_000;

export type IngestSource = "hafsql" | "chain";

/** Why HafSQL could not answer: the request-time fallback's classification (src/server/hafsql/errors.ts). */
export type HafsqlOutageReason = "breaker-open" | "not-configured" | "unavailable" | "timeout";

export type SourceReason =
  | HafsqlOutageReason
  /** INGEST_FORCE_FALLBACK. */
  | "forced"
  /** HafSQL is STALE_BLOCKS behind (or, on the chain already, still more than RECOVER_BLOCKS). */
  | "stale"
  /** HafSQL answers and is close to the head. */
  | "healthy"
  /** HafSQL is back within RECOVER_BLOCKS: the pass returns to it. */
  | "recovered"
  /** No Hive API node answered: the chain cannot be a source; HafSQL it is, whatever its state. */
  | "chain-unreachable"
  /** The HafSQL probe failed with an error that is not an outage (a bug): HafSQL, and the streams show it. */
  | "probe-failed";

export interface SourceInputs {
  forced: boolean;
  /** The chain cursor is set: the previous pass ran on the chain. */
  onChain: boolean;
  /** HafSQL's newest block, or why it could not say. */
  hafsql: { head: number } | { outage: HafsqlOutageReason } | { failed: true };
  /** The chain's last irreversible block, or null when no node answered. */
  chainLib: number | null;
}

export interface SourceDecision {
  source: IngestSource;
  reason: SourceReason;
  /** Blocks HafSQL is behind the last irreversible block; null when unknown. */
  lagBlocks: number | null;
}

export function decideIngestSource({ forced, onChain, hafsql, chainLib }: SourceInputs): SourceDecision {
  const lagBlocks = "head" in hafsql && chainLib !== null ? Math.max(0, chainLib - hafsql.head) : null;
  if (forced) return { source: "chain", reason: "forced", lagBlocks };
  if (chainLib === null) return { source: "hafsql", reason: "chain-unreachable", lagBlocks };
  if ("outage" in hafsql) return { source: "chain", reason: hafsql.outage, lagBlocks };
  if ("failed" in hafsql) return { source: "hafsql", reason: "probe-failed", lagBlocks };
  if (onChain) {
    return lagBlocks !== null && lagBlocks <= RECOVER_BLOCKS
      ? { source: "hafsql", reason: "recovered", lagBlocks }
      : { source: "chain", reason: "stale", lagBlocks };
  }
  return lagBlocks !== null && lagBlocks > STALE_BLOCKS
    ? { source: "chain", reason: "stale", lagBlocks }
    : { source: "hafsql", reason: "healthy", lagBlocks };
}

/** The chain position a pass reads up to: the last irreversible block and its time. */
export interface ChainHead {
  lib: number;
  libTime: Date;
}

/**
 * The block cursor (the last block counted as read) for a switch to the chain, from the newest
 * post or snap HafSQL put in the mirror: the block of that time, minus HANDOVER_OVERLAP_BLOCKS, but
 * never more than MAX_CATCHUP_BLOCKS back. The block of a time is estimated at 3 s a block back
 * from the head; missed blocks make the true block higher, so the estimate only adds overlap.
 * An empty mirror starts at the overlap before the head (no backfill from the chain).
 */
export function handoverCursor(newestMirrored: Date | null, { lib, libTime }: ChainHead): number {
  const floor = lib - MAX_CATCHUP_BLOCKS;
  if (newestMirrored === null) return lib - HANDOVER_OVERLAP_BLOCKS;
  const behind = Math.max(0, Math.ceil((libTime.getTime() - newestMirrored.getTime()) / (BLOCK_SECONDS * 1000)));
  return Math.min(lib, Math.max(floor, lib - behind - HANDOVER_OVERLAP_BLOCKS));
}

export interface BlockPlan {
  /** The cursor to read from (a stored cursor older than MAX_CATCHUP_BLOCKS is moved up). */
  cursor: number;
  /** Blocks jumped over that way (left to HafSQL); 0 normally. */
  skipped: number;
  /** The last block this run may read: MAX_BLOCKS_PER_RUN after the cursor, at most the head. */
  last: number;
}

/** What one run of the block source reads: from `cursor + 1` to `last`, nothing when `last <= cursor`. */
export function planBlocks(cursor: number, lib: number, maxBlocks = MAX_BLOCKS_PER_RUN): BlockPlan {
  const floor = lib - MAX_CATCHUP_BLOCKS;
  const from = Math.max(cursor, floor);
  return { cursor: from, skipped: from - cursor, last: Math.min(lib, from + maxBlocks) };
}

/** The ingest's source as /api/health shows it. Counts and times only. */
export interface IngestSourceHealth {
  /** "chain" while the block source's cursor is set and was written within CHAIN_ACTIVE_WINDOW_MS. */
  source: "hafsql" | "chain";
  /** When the block source last wrote its cursor; null when never. */
  chainRunAt: string | null;
  /** Blocks and seconds the mirror is behind the chain: the chain cursor on fallback, HafSQL's head otherwise. */
  behindBlocks: number | null;
  behindSeconds: number | null;
  /** When the content stream (HafSQL) or the block source last caught up. */
  caughtUpAt: string | null;
}

/** Blocks between the chain's head and the mirror's position, with their time; null parts when unknown. */
export function mirrorLag(chainLib: number | null, mirrorBlock: number | null): { blocks: number; seconds: number } | null {
  if (chainLib === null || mirrorBlock === null) return null;
  const blocks = Math.max(0, chainLib - mirrorBlock);
  return { blocks, seconds: blocks * BLOCK_SECONDS };
}

/**
 * The ingest job's shared settings and result shape (docs/INGEST.md). Pure.
 */

/** How far back the first run reads, and the feed's candidate window (RECOMMENDER.md §6). */
export const BACKFILL_DAYS = 7;
/** Mirrored posts and snaps older than this are deleted. Likes are kept (they never expire). */
export const RETENTION_DAYS = 30;
/**
 * Content younger than this gets its reply counts, payout, edits and deleted flag refreshed.
 * The 7-day payout window plus half a day, so the final payout is read after it happens.
 */
export const REFRESH_WINDOW_HOURS = 7 * 24 + 12;
/**
 * Replies are kept this long in our `reply` mirror: the refresh window (reply stats of content up
 * to 7.5 days old) plus a little, which also covers the automated-replier window (7 days).
 */
export const REPLY_RETENTION_DAYS = 8;
/** Communities change slowly; they are fully re-synced at most this often. */
export const COMMUNITY_SYNC_INTERVAL_HOURS = 6;
/**
 * Pause between HafSQL pages. The public node is one person's shared server: a backfill must
 * not hammer it.
 */
export const PAGE_PAUSE_MS = 250;

/**
 * HafSQL's `comments_table` ids are not stable: on 2026-12-26 at about 01:10 UTC the public node
 * rebuilt the table and every id dropped by about 160,000, so `id > cursor` found nothing for 15
 * hours while the node was otherwise current (docs/INGEST.md §15). A stream whose page comes back
 * empty checks the table's max id; below its cursor means the ids were renumbered.
 */
export const isRenumbered = (cursor: string, maxId: number | null): boolean => maxId !== null && maxId < Number(cursor);

/**
 * After a renumbering a comments_table stream restarts by time: from its last row's creation time
 * (or, without one, the newest it stored) minus this overlap. Re-reading is idempotent by key.
 */
export const REANCHOR_OVERLAP_MS = 30 * 60_000;

export type IngestStream =
  | "communities"
  | "content"
  | "replies"
  | "automated"
  | "likes"
  /** Reblogs (src/domain/reblog). */
  | "reblogs"
  | "moderation"
  | "refresh"
  | "derived"
  | "snap-communities"
  | "languages"
  /** The video a stored body leads with (`content.video_embed`). */
  | "video-embeds"
  /** Authors' account creation times (the New users feed). */
  | "account-ages"
  | "series"
  /** Authors' reputation for For you's spam floor (src/domain/user/author-reputation.data.ts). */
  | "reputations"
  /** Word frequencies and each recent post's distinctive words (src/domain/interest-profile/terms.data.ts). */
  | "terms"
  /** Anonymous per-post reading counts (src/domain/feed/read-stats.data.ts). */
  | "read-stats"
  /** Each active reader's network: authors their follows follow (src/domain/interest-profile/network.data.ts). */
  | "network"
  | "profiles"
  | "retention"
  /** Account creation's queue (docs/AUTH.md §10): one account at a time. */
  | "account-creation"
  /** The bridge from published 3Speak uploads to their Hive posts (docs/AUTH.md §9 "Video uploads"). */
  | "video-bridge"
  /** The block source's cursor (docs/INGEST.md §9): the last block read; null while on HafSQL. */
  | "chain"
  /** The chain refresh's rotation cursor: the last content id it refreshed. */
  | "chain-refresh";

/** What one stream did in one pass. Counts only: no bodies, no settings. */
export interface StreamResult {
  stream: IngestStream;
  /** Rows read from HafSQL. */
  read: number;
  /** Rows inserted, updated or deleted in our database. */
  written: number;
  /** Stream-specific counts (e.g. likes ignored, edits re-read). */
  details?: Record<string, number>;
  /** Set when the stream did nothing on purpose (e.g. communities synced recently). */
  skipped?: string;
  hafsql: QueryStats;
  /** Hive API calls, when the stream read the chain (docs/INGEST.md §9). */
  rpc?: QueryStats;
}

/** HafSQL query timings for one stream. */
export interface QueryStats {
  queries: number;
  totalMs: number;
  maxMs: number;
}

export const emptyQueryStats = (): QueryStats => ({ queries: 0, totalMs: 0, maxMs: 0 });

/** Adds `count` calls that took `ms` in all (the slowest counted as the whole batch) to `stats`. */
export function recordCalls(stats: QueryStats, count: number, ms: number): void {
  const rounded = Math.round(ms);
  stats.queries += count;
  stats.totalMs += rounded;
  stats.maxMs = Math.max(stats.maxMs, rounded);
}

/** One log line's fields for a stream result: `read=… written=… hafsql=3q/540ms(max 210ms) rpc=5c/900ms(…) …`. */
export function describeResult(result: StreamResult, durationMs: number): string {
  const { read, written, details, skipped, hafsql, rpc } = result;
  const parts = skipped
    ? [`skipped (${skipped})`]
    : [
        `read=${read}`,
        `written=${written}`,
        ...Object.entries(details ?? {}).map(([key, value]) => `${key}=${value}`),
      ];
  if (hafsql.queries > 0) {
    parts.push(`hafsql=${hafsql.queries}q/${hafsql.totalMs}ms(max ${hafsql.maxMs}ms)`);
  }
  if (rpc && rpc.queries > 0) {
    parts.push(`rpc=${rpc.queries}c/${rpc.totalMs}ms(max ${rpc.maxMs}ms)`);
  }
  parts.push(`took=${durationMs}ms`);
  return parts.join(" ");
}

import type { IngestSourceHealth } from "@/domain/ingest/ingest-source";
import type { CspMode } from "@/domain/security/content-security-policy";
import type { CspReportStats } from "@/domain/security/csp-report";

/** Who a request is for, as /api/health counts the server's chain reads: `job` outside a request. */
export type ReaderClass = "signed-in" | "crawler" | "anonymous" | "job";

/**
 * The server's chain reads since the process started (a HafSQL query, a Hive API call it tries), by
 * reader class; Hive API calls also by read (`existence <method>` in the proxy's existence check, else `page <method>`).
 */
export type ChainReadStats = Record<ReaderClass, { hafsql: number; hiveApi: number; hiveApiByRead: Record<string, number> }>;

/** GETs of one kind of page since the process started: shells, pages rendered with the browser view, server pages by reader class. */
export interface PageServeCounts {
  shell: number;
  browserView: number;
  server: Record<Exclude<ReaderClass, "job">, number>;
}

/** Post and snap (`post`) and profile (`account`) URLs served, every GET counted once by the proxy. */
export type PageServeStats = Record<"post" | "account", PageServeCounts>;

/** Health of one outside dependency. No hostnames, errors or settings: status and timing only. */
export type GatewayStatus = "ok" | "not-configured" | "failing";

export interface GatewayHealth {
  status: GatewayStatus;
  /** Round-trip time of the check in whole milliseconds; null when it was not run. */
  latencyMs: number | null;
}

/**
 * Reads answered by the Hive API fallback instead of HafSQL since the process started
 * (src/server/hafsql/fallback.ts). Read names and counts only: no accounts, keys or errors.
 */
export interface FallbackHealth {
  /** True while HAFSQL_FORCE_FALLBACK is on (local testing). */
  forced: boolean;
  /** True when a read fell back within the last FALLBACK_ACTIVE_WINDOW_MS. */
  active: boolean;
  total: number;
  lastAt: string | null;
  reads: Record<string, { count: number; lastAt: string; lastReason: string }>;
  /** Fallback answers per reason; "reserved" are anonymous requests, never sent to HafSQL (not counted above). */
  byReason?: Record<string, number>;
  /**
   * The ingest job (another process, so read from its state rows): whether it is reading the chain
   * instead of HafSQL, and how far the mirror is behind the chain (docs/INGEST.md §9). Null
   * without a database.
   */
  ingest: IngestSourceHealth | null;
}

/** A fallback this recent marks the site as running on fallback. */
export const FALLBACK_ACTIVE_WINDOW_MS = 5 * 60_000;

/** Whether the latest fallback (`lastAt`, ISO) is recent enough to call the fallback active at `now`. */
export const isFallbackActive = (lastAt: string | null, now: number): boolean =>
  lastAt !== null && now - new Date(lastAt).getTime() < FALLBACK_ACTIVE_WINDOW_MS;

export interface SystemHealth {
  /**
   * "degraded" when any gateway is failing or the mirror is stale (`fallback.ingest.contentStale`).
   * A gateway that is not configured is not a failure. Not the HTTP code: see `healthHttpStatus`.
   */
  status: "ok" | "degraded";
  checkedAt: string;
  gateways: {
    hafsql: GatewayHealth;
    hiveRpc: GatewayHealth;
    database: GatewayHealth;
  };
  fallback: FallbackHealth;
  /**
   * The process's load (docs/HAFSQL_NOTES.md §16 "Overload", "Sharing HafSQL"): requests being
   * rendered, waiting and refused by admission control (null where it is not installed); HafSQL
   * queries holding or waiting for a connection, started per second against the budget, and refused
   * by reason (anonymous request, rate, busy); Hive API calls per second against the budget and the
   * anonymous shares, refusals by reason, and each public node's state.
   */
  load?: {
    admission: { inFlight: number; queued: number; shed: { page: number; prefetch: number }; maxInFlight: number; maxQueued: number } | null;
    hafsql: {
      inFlight: number;
      refused: number;
      refusedBy: { reserved: number; rate: number; busy: number };
      abandoned: number;
      queriesPerSecond: number;
      maxQueriesPerSecond: number;
    };
    hiveRpc: {
      callsPerSecond: number;
      maxCallsPerSecond: number;
      refused: number;
      /** Calls not tried: global budget, anonymous share, anonymous page share, no node with room. */
      refusedBy: { budget: number; anonymous: number; "anonymous-pages": number; nodes: number };
      anonymous: { callsPerSecond: number; maxCallsPerSecond: number };
      anonymousPages: { callsPerSecond: number; maxCallsPerSecond: number };
      nodes: {
        node: string;
        state: "healthy" | "cooling" | "failing";
        coolingUntil: string | null;
        inFlight: number;
        callsPerSecond: number;
        calls: number;
        rateLimited: number;
        failures: number;
      }[];
    };
    /**
     * Optional reads answered without their fact because a gateway refused them on purpose (HafSQL
     * reserved, a budget spent: `refusable`, src/domain/source/source.data.ts), per read and reason.
     */
    refusedReads?: { total: number; reads: Record<string, Partial<Record<"reserved" | "busy", number>>> };
  };
  /** The Content-Security-Policy's mode and the violations browsers reported (docs/SECURITY.md). */
  csp?: { mode: CspMode; reports: CspReportStats };
  /** Account creation (docs/AUTH.md §10): on or off, and the app account's claimed tokens (null when off or unknown). Nothing else. */
  accountCreation: { enabled: boolean; tokens: number | null };
  /** The reader's browser reads the chain (docs/HAFSQL_NOTES.md §20): the switch, pages served by how, the server's own chain reads by reader class. */
  browserReads?: { enabled: boolean; pages: PageServeStats; serverChainReads: ChainReadStats };
}

const anyGatewayFailing = (gateways: SystemHealth["gateways"]): boolean =>
  Object.values(gateways).some((gateway) => gateway.status === "failing");

/**
 * The body's status: "degraded" when a gateway is failing, or when the mirror has had no new post
 * or snap for MIRROR_STALE_SECONDS (`contentStale`): every gateway may answer while feeds go stale.
 */
export function overallStatus(gateways: SystemHealth["gateways"], ingest: IngestSourceHealth | null = null): SystemHealth["status"] {
  return anyGatewayFailing(gateways) || ingest?.contentStale === true ? "degraded" : "ok";
}

/**
 * The HTTP code of /api/health: 503 only when a gateway is failing. A stale mirror stays in the
 * body (`status`, `fallback.ingest.contentStale`) and never changes the code: the deploy script
 * rolls back on a non-2xx health check, which runs before the ingest can refresh the mirror, so a
 * stale mirror there would block the very deploy that fixes it (2026-12-26, docs/INGEST.md §15).
 */
export const healthHttpStatus = (health: Pick<SystemHealth, "gateways">): 200 | 503 =>
  anyGatewayFailing(health.gateways) ? 503 : 200;

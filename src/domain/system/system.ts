import type { IngestSourceHealth } from "@/domain/ingest/ingest-source";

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
  /** "degraded" when any gateway is failing. A gateway that is not configured is not a failure. */
  status: "ok" | "degraded";
  checkedAt: string;
  gateways: {
    hafsql: GatewayHealth;
    hiveRpc: GatewayHealth;
    database: GatewayHealth;
  };
  fallback: FallbackHealth;
  /** Account creation (docs/AUTH.md §10): on or off, and the app account's claimed tokens (null when off or unknown). Nothing else. */
  accountCreation: { enabled: boolean; tokens: number | null };
}

/**
 * "degraded" when a gateway is failing, or when the mirror has had no new post or snap for
 * MIRROR_STALE_SECONDS (`contentStale`): every gateway may answer while feeds go stale.
 */
export function overallStatus(gateways: SystemHealth["gateways"], ingest: IngestSourceHealth | null = null): SystemHealth["status"] {
  const failing = Object.values(gateways).some((gateway) => gateway.status === "failing");
  return failing || ingest?.contentStale === true ? "degraded" : "ok";
}

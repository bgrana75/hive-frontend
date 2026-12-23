/**
 * Snaps settings: the microblog containers we read, and where a snap written here goes. Public;
 * safe on server and client. Adding a container is one entry in SNAP_CONTAINER_CONFIG: the
 * ingest, the "via" badge, the composer's tags and the timeline's app filter all read it.
 */

/** One microblog container: an account whose posts collect snaps as top-level replies. */
export interface SnapContainerConfig {
  /** The container account. */
  account: string;
  /** Its value in the timeline's app filter (`/snaps?app=…`): short, stable, URL-safe. */
  slug: string;
  /** The app's name as its users know it (a brand name, not translated): the "via" badge, the filter. */
  app: string;
  /** `json_metadata.tags` the app's own composer writes on a snap, first; hashtags in the body follow. */
  tags: readonly string[];
}

/**
 * The containers, in the filter's order. An observation, not a chain rule (docs/HAFSQL_NOTES.md
 * §6). Tags as each app's own composer writes them (read from chain, 2026-12-23): PeakD
 * `["snaps"]`, Ecency `["ecency", "waves"]`-style hashtags (we write `waves`), InLeo
 * `["leofinance"]`, Sportsblock `["sportsblock", "sportsbites"]`.
 */
export const SNAP_CONTAINER_CONFIG: readonly SnapContainerConfig[] = [
  { account: "peak.snaps", slug: "snaps", app: "Snaps", tags: ["snaps"] },
  { account: "ecency.waves", slug: "waves", app: "Waves", tags: ["waves"] },
  { account: "leothreads", slug: "threads", app: "Threads", tags: ["leofinance"] },
  { account: "sportsbites", slug: "sportsbites", app: "Sportsbites", tags: ["sportsblock", "sportsbites"] },
];

/**
 * Owner decision, 2026-12-23: which container a snap written here goes into. A new snap is a
 * reply to the newest post of this one account, so it also shows on that app (PeakD Snaps /
 * Snapie for `peak.snaps`). Must be one of SNAP_CONTAINER_CONFIG (checked by a test).
 */
export const SNAP_COMPOSE_CONTAINER = "peak.snaps";

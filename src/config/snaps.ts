/**
 * Snaps settings that are product decisions, not chain facts. Public; safe on server and client.
 *
 * OWNER DECISION (open, 2026-12-23): which microblog container a snap written here goes into. The
 * timeline reads every container (SNAP_CONTAINERS in src/domain/content/content.ts); a new snap
 * is a reply to the newest post of this one account, so it also shows on that app (PeakD Snaps /
 * Snapie for `peak.snaps`). Must be one of SNAP_CONTAINERS (checked by a test).
 */
export const SNAP_COMPOSE_CONTAINER = "peak.snaps";

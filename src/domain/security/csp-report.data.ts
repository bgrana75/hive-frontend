import "server-only";

import { createLogger, throttledLogger } from "@/server/logger";
import { clientIp } from "@/server/request";
import { singleton } from "@/server/singleton";

import {
  createCspReportCounts,
  createFixedWindowLimiter,
  CSP_REPORT_LIMIT,
  CSP_REPORT_MAX_BYTES,
  parseCspReport,
  violationKey,
  type CspReportStats,
} from "./csp-report";

/**
 * Content-Security-Policy violation reports: rate-limited per requester in memory, counted for
 * /api/health, one throttled log line per directive and blocked source a minute. The line names
 * the directive, the blocked origin and the page's path; never a query, an IP or a reader.
 */

const reports = singleton("csp-reports", () => ({
  counts: createCspReportCounts(),
  limiter: createFixedWindowLimiter(CSP_REPORT_LIMIT),
  log: throttledLogger(createLogger("csp")),
}));

export type CspReportOutcome = "counted" | "dropped";

/** Counts what one report request's body holds; null (not read: too large) or over the requester's limit is dropped. */
export async function recordCspReport(text: string | null): Promise<CspReportOutcome> {
  const { counts, limiter, log } = reports;
  if (text === null || text.length > CSP_REPORT_MAX_BYTES || !limiter.hit(await clientIp())) {
    counts.drop();
    return "dropped";
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const violations = parseCspReport(body);
  if (!violations) {
    counts.drop();
    return "dropped";
  }
  for (const violation of violations) {
    counts.count(violation);
    const key = violationKey(violation);
    log.info(key, `${violation.disposition === "enforce" ? "blocked" : "would block"} ${key} on ${violation.path}`);
  }
  return "counted";
}

export const cspReportStats = (): CspReportStats => reports.counts.stats();

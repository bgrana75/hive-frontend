import { z } from "zod";

/**
 * Content-Security-Policy violation reports (docs/SECURITY.md "Content-Security-Policy"): the two
 * formats browsers send, reduced to a summary that carries no query string and nothing about the
 * reader — the directive, where the blocked thing came from (an origin or a keyword), and the page's
 * path. Pure; the endpoint is src/app/api/csp-report, the counts src/domain/security/csp-report.data.ts.
 */

/** Reports one request may carry (the Reporting API batches); more are ignored. */
export const CSP_REPORT_MAX_PER_REQUEST = 20;
/** The largest body read, in bytes: a report is well under 2 KB. */
export const CSP_REPORT_MAX_BYTES = 16 * 1024;
/** Report requests accepted per requester per minute; more answer 204 without being read. */
export const CSP_REPORT_LIMIT = { limit: 30, windowMs: 60_000 } as const;

const text = z.string().max(4096);

/** `Content-Type: application/csp-report` (the `report-uri` format). */
const legacyReportSchema = z.object({
  "csp-report": z.object({
    "document-uri": text.optional(),
    "effective-directive": text.optional(),
    "violated-directive": text.optional(),
    "blocked-uri": text.optional(),
    disposition: text.optional(),
  }),
});

/** `Content-Type: application/reports+json` (the Reporting API, `report-to`): an array of reports. */
const reportingApiSchema = z
  .array(
    z.object({
      type: z.string(),
      body: z
        .object({
          documentURL: text.optional(),
          effectiveDirective: text.optional(),
          blockedURL: text.optional(),
          disposition: text.optional(),
        })
        .optional(),
    }),
  )
  .max(100);

export interface CspViolation {
  /** The directive that refused, e.g. `script-src-elem`. */
  directive: string;
  /** Where the blocked thing came from: an origin (`https://example.com`) or a keyword (`inline`, `eval`, `data`). */
  blocked: string;
  /** The page's path, without its query (`/@alice/post`). */
  path: string;
  disposition: "enforce" | "report";
}

const KEYWORDS = new Set(["inline", "eval", "wasm-eval", "data", "blob", "self", "trusted-types-policy", "trusted-types-sink"]);

/** An origin or a keyword, never a path or a query (they can carry a reader's data). */
export function blockedSourceOf(value: string | undefined): string {
  if (!value) return "unknown";
  if (KEYWORDS.has(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" || url.protocol === "wss:" || url.protocol === "ws:" ? url.origin : url.protocol.replace(/:$/, "");
  } catch {
    return "other";
  }
}

/** The page's path without its query or fragment. */
export function documentPathOf(value: string | undefined): string {
  if (!value) return "unknown";
  try {
    return new URL(value).pathname.slice(0, 200);
  } catch {
    return "unknown";
  }
}

const directiveOf = (value: string | undefined): string => (value ? (value.split(/\s+/)[0] ?? "unknown").slice(0, 40) : "unknown");
const dispositionOf = (value: string | undefined): CspViolation["disposition"] => (value === "enforce" ? "enforce" : "report");

/** The violations in a report body, or null when it is neither format. */
export function parseCspReport(body: unknown): CspViolation[] | null {
  const legacy = legacyReportSchema.safeParse(body);
  if (legacy.success) {
    const report = legacy.data["csp-report"];
    return [
      {
        directive: directiveOf(report["effective-directive"] ?? report["violated-directive"]),
        blocked: blockedSourceOf(report["blocked-uri"]),
        path: documentPathOf(report["document-uri"]),
        disposition: dispositionOf(report.disposition),
      },
    ];
  }
  const batch = reportingApiSchema.safeParse(body);
  if (!batch.success) return null;
  return batch.data
    .filter((report) => report.type === "csp-violation" && report.body)
    .slice(0, CSP_REPORT_MAX_PER_REQUEST)
    .map(({ body: report }) => ({
      directive: directiveOf(report?.effectiveDirective),
      blocked: blockedSourceOf(report?.blockedURL),
      path: documentPathOf(report?.documentURL),
      disposition: dispositionOf(report?.disposition),
    }));
}

/** The key a violation is counted and logged under: the directive and the blocked source, never the page. */
export const violationKey = ({ directive, blocked }: CspViolation): string => `${directive} ${blocked}`;

/** Keys remembered at most by the counts and the limiter; the oldest go first. */
const MAX_KEYS = 2_000;

export interface FixedWindowLimiter {
  /** Counts one hit for `key`; false once the key is over its limit in this window. */
  hit(key: string): boolean;
}

/** An in-memory fixed-window limiter with a bounded key map (reports are cheap and need no database row). */
export function createFixedWindowLimiter({ limit, windowMs }: { limit: number; windowMs: number }, now: () => number = Date.now): FixedWindowLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key) {
      const at = now();
      const current = windows.get(key);
      if (current && at - current.start < windowMs) {
        current.count += 1;
        return current.count <= limit;
      }
      windows.delete(key);
      windows.set(key, { start: at, count: 1 });
      while (windows.size > MAX_KEYS) windows.delete(windows.keys().next().value as string);
      return true;
    },
  };
}

export interface CspReportStats {
  /** Violations counted since the process started. */
  total: number;
  /** Report requests refused: over the per-requester limit, too large, or not a report. */
  dropped: number;
  /** Counts per `violationKey`, the most frequent first (at most 50). */
  violations: Record<string, number>;
}

export interface CspReportCounts {
  count(violation: CspViolation): void;
  drop(): void;
  stats(): CspReportStats;
}

export function createCspReportCounts(): CspReportCounts {
  let total = 0;
  let dropped = 0;
  const counts = new Map<string, number>();
  return {
    count(violation) {
      total += 1;
      const key = violationKey(violation);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (counts.size > MAX_KEYS) counts.delete(counts.keys().next().value as string);
    },
    drop() {
      dropped += 1;
    },
    stats: () => ({
      total,
      dropped,
      violations: Object.fromEntries([...counts].sort(([, a], [, b]) => b - a).slice(0, 50)),
    }),
  };
}

import { CSP_REPORT_MAX_BYTES } from "@/domain/security/csp-report";
import { recordCspReport } from "@/domain/security/csp-report.data";

/**
 * Where browsers send Content-Security-Policy violation reports (`report-uri`, on our own origin;
 * docs/SECURITY.md): `application/csp-report` or `application/reports+json`. Always 204, so a browser
 * never retries; over the per-requester limit, too large or malformed, a report is only counted as
 * dropped. A body declared larger than the limit is not read.
 */
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  const text = declared > CSP_REPORT_MAX_BYTES ? null : await request.text().catch(() => null);
  await recordCspReport(text);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

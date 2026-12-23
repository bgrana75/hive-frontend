import { MAX_READING_BODY_BYTES, readingReportSchema, type ReadingReportResult } from "@/domain/reading/reading";
import { recordReadingReport } from "@/domain/reading/reading-report.data";

const STATUS: Record<ReadingReportResult["status"], number> = {
  stored: 200,
  off: 200,
  invalid: 400,
  "not-logged-in": 401,
  forbidden: 403,
  "rate-limited": 429,
  unavailable: 503,
};

/**
 * POST /api/reading/events — the logged-in reader's impressions, opens and reading time
 * (src/domain/reading/reading.ts), sent by the browser in batches with `fetch(…, { keepalive })` or
 * `navigator.sendBeacon` (as text/plain, which a beacon may send without a preflight; the body is
 * JSON `{ events: [...] }`). Same origin and a session only; answers `{ status }`, `off` when the
 * account turned personalisation off (nothing stored, the browser stops sending). Never cached,
 * never logged. Public pages are unaffected: only the browser calls this.
 */
export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  const parsed = text.length <= MAX_READING_BODY_BYTES ? readingReportSchema.safeParse(safeJson(text)) : null;
  // Our database not answering (or a table not migrated yet) drops the report: reading signals are
  // best effort, and the browser does not retry.
  const result: ReadingReportResult = parsed?.success
    ? await recordReadingReport(parsed.data).catch((): ReadingReportResult => ({ status: "unavailable" }))
    : { status: "invalid" };
  return Response.json({ status: result.status }, { status: STATUS[result.status], headers: { "Cache-Control": "no-store" } });
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

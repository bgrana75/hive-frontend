import "server-only";

import { pruneContent } from "@/domain/content/content.data";
import { pruneImageUploadAudit } from "@/domain/media/image-upload-audit.data";
import { pruneReadingEvents } from "@/domain/reading/reading.data";
import { pruneReblogs } from "@/domain/reblog/reblog.data";
import { pruneSigningAudit } from "@/domain/signing/signing-audit.data";
import { pruneExpiredPendingActions } from "@/domain/viewer/pending-action.data";

import { emptyQueryStats, type StreamResult } from "./ingest";
import { finishRun } from "./ingest.data";

/**
 * The full pass's retention stream: everything our database keeps only for a while, deleted in
 * one place.
 * - mirrored posts and snaps older than RETENTION_DAYS (content.data.ts);
 * - signing audit rows older than SIGNING_AUDIT_RETENTION_DAYS, 90 (signing-audit.data.ts);
 * - image upload audit rows older than IMAGE_UPLOAD_AUDIT_RETENTION_DAYS, 90 (image-upload-audit.data.ts);
 * - the viewer's pending actions past their expiry, 10 minutes (pending-action.data.ts);
 * - raw reading events older than READING_EVENT_RETENTION_DAYS, 90 (reading.data.ts); the
 *   aggregate, the account's interest profile, is kept;
 * - reblogs older than REBLOG_RETENTION_DAYS, 180 (reblog.data.ts).
 * Each part runs on its own; when one fails, the others still count and the run is recorded, then
 * the stream throws naming the failed part, so the ingest logs it like any failed stream.
 */
export async function pruneRetention(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const parts = [
    ["content", pruneContent(now)],
    ["signing audit", pruneSigningAudit(now)],
    ["image upload audit", pruneImageUploadAudit(now)],
    ["pending actions", pruneExpiredPendingActions(now)],
    ["reading events", pruneReadingEvents(now)],
    ["reblogs", pruneReblogs(now)],
  ] as const;
  // Each part on its own: one failing (a table not migrated yet, a lock) does not stop the others.
  const settled = await Promise.allSettled(parts.map(([, run]) => run));
  const count = settled.reduce((sum, outcome) => sum + (outcome.status === "fulfilled" ? outcome.value : 0), 0);
  await finishRun("retention", { completed: true, count, durationMs: Math.round(performance.now() - started) });
  const failed = settled.flatMap((outcome, index) =>
    outcome.status === "rejected" ? [`${parts[index][0]}: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`] : [],
  );
  if (failed.length > 0) throw new Error(`retention part(s) failed (the others ran): ${failed.join("; ")}`);
  return { stream: "retention", read: 0, written: count, hafsql: emptyQueryStats() };
}

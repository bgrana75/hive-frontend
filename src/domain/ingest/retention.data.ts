import "server-only";

import { pruneContent } from "@/domain/content/content.data";
import { pruneReadingEvents } from "@/domain/reading/reading.data";
import { pruneSigningAudit } from "@/domain/signing/signing-audit.data";
import { pruneExpiredPendingActions } from "@/domain/viewer/pending-action.data";

import { emptyQueryStats, type StreamResult } from "./ingest";
import { finishRun } from "./ingest.data";

/**
 * The full pass's retention stream: everything our database keeps only for a while, deleted in
 * one place.
 * - mirrored posts and snaps older than RETENTION_DAYS (content.data.ts);
 * - signing audit rows older than SIGNING_AUDIT_RETENTION_DAYS, 90 (signing-audit.data.ts);
 * - the viewer's pending actions past their expiry, 10 minutes (pending-action.data.ts);
 * - raw reading events older than READING_EVENT_RETENTION_DAYS, 90 (reading.data.ts); the
 *   aggregate, the account's interest profile, is kept.
 */
export async function pruneRetention(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const [content, audit, pending, reading] = await Promise.all([
    pruneContent(now),
    pruneSigningAudit(now),
    pruneExpiredPendingActions(now),
    pruneReadingEvents(now),
  ]);
  const count = content + audit + pending + reading;
  await finishRun("retention", { completed: true, count, durationMs: Math.round(performance.now() - started) });
  return { stream: "retention", read: 0, written: count, hafsql: emptyQueryStats() };
}

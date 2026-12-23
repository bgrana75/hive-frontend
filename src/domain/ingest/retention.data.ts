import "server-only";

import { pruneContent } from "@/domain/content/content.data";
import { pruneImageUploadAudit } from "@/domain/media/image-upload-audit.data";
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
 * - the viewer's pending actions past their expiry, 10 minutes (pending-action.data.ts).
 */
export async function pruneRetention(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const [content, audit, uploads, pending] = await Promise.all([
    pruneContent(now),
    pruneSigningAudit(now),
    pruneImageUploadAudit(now),
    pruneExpiredPendingActions(now),
  ]);
  const count = content + audit + uploads + pending;
  await finishRun("retention", { completed: true, count, durationMs: Math.round(performance.now() - started) });
  return { stream: "retention", read: 0, written: count, hafsql: emptyQueryStats() };
}

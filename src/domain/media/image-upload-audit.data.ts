import "server-only";

import { getDb } from "@/server/db";

/**
 * The audit of image uploads (`image_upload_audit`, docs/AUTH.md §9 "Image uploads"): one row per
 * attempt, written before anything is signed, so an abusive upload stored under the app account's
 * name can be traced to the user who sent it. Kept apart from image-upload.data.ts so the ingest
 * job's retention can prune it without loading the signer or the hoster gateway.
 */

/** Audit rows are kept this long, then deleted by the full ingest pass's retention stream. */
export const IMAGE_UPLOAD_AUDIT_RETENTION_DAYS = 90;

export type ImageUploadOutcome = "started" | "uploaded" | "refused" | "failed";

export interface ImageUploadAuditEntry {
  account: string;
  sizeBytes: number;
  contentType: string | null;
  outcome: ImageUploadOutcome;
  reason?: string | null;
}

export async function writeImageUploadAudit(entry: ImageUploadAuditEntry): Promise<bigint> {
  const row = await getDb().imageUploadAudit.create({
    data: { account: entry.account, sizeBytes: entry.sizeBytes, contentType: entry.contentType, outcome: entry.outcome, reason: entry.reason ?? null },
    select: { id: true },
  });
  return row.id;
}

export async function finishImageUploadAudit(id: bigint, outcome: ImageUploadOutcome, reason: string | null, url: string | null): Promise<void> {
  await getDb().imageUploadAudit.update({ where: { id }, data: { outcome, reason, url } });
}

/** Deletes audit rows older than IMAGE_UPLOAD_AUDIT_RETENTION_DAYS; returns how many. Indexed on created_at. */
export async function pruneImageUploadAudit(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IMAGE_UPLOAD_AUDIT_RETENTION_DAYS * 86_400_000);
  const { count } = await getDb().imageUploadAudit.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}

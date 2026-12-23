import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import type { SigningOutcome } from "./signing";

/**
 * The signer's audit trail (`signing_audit`, docs/AUTH.md §4): one row per attempt, written before
 * anything is signed. Kept apart from signing.data.ts so the ingest job's retention can prune it
 * without loading the signer gateway.
 */

/** Audit rows are kept this long, then deleted by the full ingest pass's retention stream. */
export const SIGNING_AUDIT_RETENTION_DAYS = 90;

export async function writeAudit(
  account: string,
  action: string,
  detail: Prisma.InputJsonValue,
  outcome: SigningOutcome,
  reason: string | null = null,
  txId: string | null = null,
): Promise<bigint> {
  const row = await getDb().signingAudit.create({ data: { account, action, detail, outcome, reason, txId }, select: { id: true } });
  return row.id;
}

export async function finishAudit(id: bigint, outcome: SigningOutcome, reason: string | null, txId: string | null): Promise<void> {
  await getDb().signingAudit.update({ where: { id }, data: { outcome, reason, txId } });
}

/** Deletes audit rows older than SIGNING_AUDIT_RETENTION_DAYS; returns how many. Indexed on created_at. */
export async function pruneSigningAudit(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - SIGNING_AUDIT_RETENTION_DAYS * 86_400_000);
  const { count } = await getDb().signingAudit.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}

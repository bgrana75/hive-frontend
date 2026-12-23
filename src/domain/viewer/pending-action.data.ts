import "server-only";

import { revalidateTag } from "next/cache";

import { getDb } from "@/server/db";

import { PENDING_ACTION_TTL_MS, type PendingKind } from "./viewer";

/**
 * The viewer's pending posting actions (`pending_action`): written right after a broadcast, read on
 * top of HafSQL by viewer.data.ts, pruned by the ingest's retention stream. Kept apart from
 * viewer.data.ts because that file reads the session, which the ingest job (plain Node) cannot.
 */

/** The cache tag of a viewer's HafSQL reads (viewer.data.ts). */
export const viewerTag = (account: string) => `viewer:${account}`;

/**
 * Records a posting action just broadcast for `account` (from the session) as pending, replacing
 * an older one on the same target, and marks the viewer's cached reads stale. Only that viewer's
 * own buttons change; it expires after PENDING_ACTION_TTL_MS. Server Actions only.
 */
export async function recordPendingAction(account: string, kind: PendingKind, target: string, value: number, txId: string | null): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PENDING_ACTION_TTL_MS);
  await getDb().pendingAction.upsert({
    where: { account_kind_target: { account, kind, target } },
    create: { account, kind, target, value, txId, createdAt: now, expiresAt },
    update: { value, txId, createdAt: now, expiresAt },
  });
  // Stale-while-revalidate: the next read is served at once and refreshed behind it (no page re-render).
  revalidateTag(viewerTag(account), "max");
}

/** Deletes expired pending actions; returns how many (the full ingest pass's retention stream). */
export async function pruneExpiredPendingActions(now: Date = new Date()): Promise<number> {
  const { count } = await getDb().pendingAction.deleteMany({ where: { expiresAt: { lt: now } } });
  return count;
}

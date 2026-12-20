import "server-only";

import { contentKey } from "@/domain/content/content";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";

import {
  PENDING_LIKE_TTL_MS,
  viewerLikeState,
  type LikeAction,
  type LikeIntent,
  type LikeTarget,
  type LikeViewerState,
} from "./like";

/**
 * The logged-in viewer's side of likes: their pending likes and their like state for a page. Kept
 * apart from `like.data.ts` (the ingest's index) because it reads the session, which only exists
 * inside a Next.js request; the ingest job runs outside Next.js and never imports this file.
 */

/**
 * Records likes the user's wallet just broadcast as pending (LIKES_SPEC §6). `account` must come
 * from the session (the caller is a Server Action that verified it). A newer intent for the same
 * item replaces the older one. Not trusted as fact: it changes only this user's view, and expires
 * unless the ingest sees the operation on chain (`writeLikePage`).
 */
export async function recordPendingLikes(account: string, intents: readonly LikeIntent[], txId: string | null): Promise<void> {
  if (intents.length === 0) return;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PENDING_LIKE_TTL_MS);
  const rows = JSON.stringify(intents.map(({ author, permlink, action }) => ({ author, permlink, action })));
  await getDb().$executeRaw`
    INSERT INTO pending_like AS p (account, author, permlink, action, tx_id, created_at, expires_at)
    SELECT ${account}, r.author, r.permlink, r.action, ${txId}, ${now}, ${expiresAt}
    FROM jsonb_to_recordset(${rows}::jsonb) AS r(author text, permlink text, action text)
    ON CONFLICT (account, author, permlink) DO UPDATE SET
      action = EXCLUDED.action, tx_id = EXCLUDED.tx_id, created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at`;
}

interface ViewerLikeRow {
  author: string;
  permlink: string;
  count: number | null;
  liked: boolean;
  pending: string | null;
}

export type ViewerLikeStatesResult =
  | { status: "ok"; states: Record<string, LikeViewerState> }
  | { status: "not-logged-in" | "rate-limited" };

/**
 * The logged-in viewer's like state for a page of items, keyed with `contentKey`: fresh counts and
 * whether they like each one (their unconfirmed likes included). One query by primary keys. The
 * account is the session's. Request-time and per user, so never part of a cached page: the browser
 * asks for it after the page arrives (`/api/likes/state`).
 */
export async function getLikeStatesForViewer(targets: readonly LikeTarget[]): Promise<ViewerLikeStatesResult> {
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  if (!(await hitRateLimit("likeState", `account:${session.account}`)).allowed) return { status: "rate-limited" };
  const rows = await getDb().$queryRaw<ViewerLikeRow[]>`
    SELECT k.author, k.permlink, c.count,
      EXISTS (SELECT 1 FROM "like" l
        WHERE l.account = ${session.account} AND l.author = k.author AND l.permlink = k.permlink) AS liked,
      (SELECT p.action FROM pending_like p
        WHERE p.account = ${session.account} AND p.author = k.author AND p.permlink = k.permlink
          AND p.expires_at > now()) AS pending
    FROM unnest(${targets.map(({ author }) => author)}::text[], ${targets.map(({ permlink }) => permlink)}::text[])
      AS k(author, permlink)
    LEFT JOIN like_count c ON c.author = k.author AND c.permlink = k.permlink`;
  const asAction = (value: string | null): LikeAction | null => (value === "like" || value === "unlike" ? value : null);
  return {
    status: "ok",
    states: Object.fromEntries(
      rows.map((row) => [contentKey(row.author, row.permlink), viewerLikeState(row.count ?? 0, row.liked, asAction(row.pending))]),
    ),
  };
}

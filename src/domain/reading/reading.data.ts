import "server-only";

import type { SeenStats } from "@/domain/feed/for-you";
import { deleteInterestProfile, markProfileDirty } from "@/domain/interest-profile/interest-profile.data";
import { deleteNotInterested } from "@/domain/not-interested/not-interested.data";
import { getDb } from "@/server/db";

import { READING_EVENT_RETENTION_DAYS } from "./reading";

/**
 * The reading-signals DAL (see reading.ts for what is collected and why). Every function acts for
 * an account the caller already authorised; nothing here is ever exposed to another user, and
 * nothing is logged (no account, no post, no count). No session here, so the ingest job can use it;
 * storing a report from the browser is reading-report.data.ts.
 */

/** Whether the account lets us personalise (Settings → Privacy). No row = on. */
export async function getPersonalise(account: string): Promise<boolean> {
  const row = await getDb().readingPreference.findUnique({ where: { account }, select: { personalise: true } });
  return row?.personalise ?? true;
}

/** Turns personalisation on or off. Off stops collection and makes For you non-personal; it deletes nothing. */
export async function setPersonalise(account: string, personalise: boolean): Promise<void> {
  await getDb().readingPreference.upsert({ where: { account }, create: { account, personalise }, update: { personalise } });
  if (personalise) await markProfileDirty(account);
}

/**
 * Deletes the account's reading history (every raw event), its "Not interested" marks and its
 * interest profile, which is rebuilt from likes and saves on next use.
 */
export async function clearReadingHistory(account: string): Promise<number> {
  const { count } = await getDb().readingEvent.deleteMany({ where: { account } });
  await deleteNotInterested(account);
  await deleteInterestProfile(account);
  return count;
}

/**
 * What the account's reading events between `from` and `before` say about mirrored posts, by
 * mirror id: times shown, when last shown, and whether it was engaged with (opened, read, pictures
 * browsed). By the (account, created_at) index. Bounded by `before` (the feed's first-page clock),
 * so every page of one scroll sees the same history.
 */
export async function seenStats(account: string, from: Date, before: Date): Promise<Map<number, SeenStats>> {
  const rows = await getDb().$queryRaw<{ id: number; impressions: number; opened: boolean; last_shown: Date | null }[]>`
    SELECT c.id,
      (count(*) FILTER (WHERE e.kind = 'impression'))::int AS impressions,
      bool_or(e.kind <> 'impression') AS opened,
      max(e.created_at) FILTER (WHERE e.kind = 'impression') AS last_shown
    FROM reading_event e
    JOIN content c ON c.author = e.author AND c.permlink = e.permlink
    WHERE e.account = ${account} AND e.created_at > ${from} AND e.created_at < ${before}
    GROUP BY c.id`;
  return new Map(rows.map((row) => [row.id, { impressions: row.impressions, opened: row.opened, lastShownAt: row.last_shown }]));
}

/** Deletes raw reading events older than READING_EVENT_RETENTION_DAYS (the retention stream). */
export async function pruneReadingEvents(now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - READING_EVENT_RETENTION_DAYS * 86_400_000);
  const { count } = await getDb().readingEvent.deleteMany({ where: { createdAt: { lt: before } } });
  return count;
}

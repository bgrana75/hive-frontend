import "server-only";

import type { ContentTarget } from "@/domain/content/content";
import { markProfileDirty } from "@/domain/interest-profile/interest-profile.data";
import { markedStatesOf } from "@/domain/post/marked-posts";
import { getDb } from "@/server/db";

/**
 * The "Not interested" DAL (not-interested.ts). Every function acts for an account the caller took
 * from the session; a row is never shown to anyone else, and nothing is logged. Per user, so never
 * cached across requests. No session here (the reading DAL, which jobs import, calls it); the page
 * is `not-interested-page.data.ts`.
 */

/** Marks or unmarks a post as not interesting for the account (idempotent), and marks its interest profile for a rebuild. */
export async function setNotInterested(account: string, target: ContentTarget, on: boolean): Promise<void> {
  const db = getDb();
  if (on) {
    await db.notInterested.upsert({
      where: { account_author_permlink: { account, author: target.author, permlink: target.permlink } },
      create: { account, author: target.author, permlink: target.permlink },
      update: {},
    });
  } else {
    await db.notInterested.deleteMany({ where: { account, author: target.author, permlink: target.permlink } });
  }
  await markProfileDirty(account);
}

/** Which of the targets the account marked, keyed `author/permlink` (the viewer-state batch). One query by primary key. */
export async function notInterestedStates(account: string, targets: readonly ContentTarget[]): Promise<Record<string, boolean>> {
  const rows = await getDb().$queryRaw<ContentTarget[]>`
    SELECT n.author, n.permlink FROM not_interested n
    JOIN unnest(${targets.map(({ author }) => author)}::text[], ${targets.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      ON n.author = k.author AND n.permlink = k.permlink
    WHERE n.account = ${account}`;
  return markedStatesOf(targets, rows);
}

/**
 * The mirror ids of the posts `account` marked between `from` and `before` (For you leaves them out).
 * By `not_interested (account, created_at DESC)`, then the mirror's (author, permlink) key. A mark
 * can only come after its post, so the candidate window's start bounds it.
 */
export async function notInterestedContentIds(account: string, from: Date, before: Date): Promise<number[]> {
  const rows = await getDb().$queryRaw<{ id: number }[]>`
    SELECT c.id
    FROM not_interested n
    JOIN content c ON c.author = n.author AND c.permlink = n.permlink
    WHERE n.account = ${account} AND n.created_at > ${from} AND n.created_at < ${before}`;
  return rows.map(({ id }) => id);
}

/** Deletes every mark of the account (with its reading history: Settings → Privacy → Clear). */
export async function deleteNotInterested(account: string): Promise<number> {
  const { count } = await getDb().notInterested.deleteMany({ where: { account } });
  return count;
}

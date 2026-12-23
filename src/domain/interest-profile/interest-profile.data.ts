import "server-only";

import { getDb } from "@/server/db";

/**
 * Interest signals from the user's posting actions (`interest_signal`, docs/RECOMMENDER.md §2):
 * recorded now, read by the recommender when it is built (PLAN 6.2). Personal data: the account's
 * own, never exposed beyond what the chain already shows. Votes are never recorded here
 * (CLAUDE.md §6). The account always comes from the session.
 */

/** Signal kinds: commenting on a post, following an author, joining a community. */
export type InterestSignalKind = "comment" | "follow" | "community";

/** Records (or repeats) a signal: one row per account, kind and target; a repeat bumps `count` and `last_at`. */
export async function recordInterestSignal(account: string, kind: InterestSignalKind, target: string): Promise<void> {
  const now = new Date();
  await getDb().interestSignal.upsert({
    where: { account_kind_target: { account, kind, target } },
    create: { account, kind, target, count: 1, firstAt: now, lastAt: now },
    update: { count: { increment: 1 }, lastAt: now },
  });
}

/** Removes a signal (unfollowing an author, leaving a community). */
export async function removeInterestSignal(account: string, kind: InterestSignalKind, target: string): Promise<void> {
  await getDb().interestSignal.deleteMany({ where: { account, kind, target } });
}

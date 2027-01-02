import "server-only";

import { connection } from "next/server";

import type { ContentTarget } from "@/domain/content/content";
import { markProfileDirty } from "@/domain/interest-profile/interest-profile.data";
import { markedStatesOf } from "@/domain/post/marked-posts";
import { markedPage, markedQuery } from "@/domain/post/marked-posts.data";
import type { PostFeedPage } from "@/domain/post/post";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";

/**
 * The bookmarks DAL. Every function acts for an account the caller took from the session; a
 * bookmark is never shown to anyone else. Per user, so never cached across requests.
 */

/** Saves or unsaves a post for the account (idempotent), and marks its interest profile for a rebuild. */
export async function setBookmark(account: string, target: ContentTarget, saved: boolean): Promise<void> {
  const db = getDb();
  if (saved) {
    await db.bookmark.upsert({
      where: { account_author_permlink: { account, author: target.author, permlink: target.permlink } },
      create: { account, author: target.author, permlink: target.permlink },
      update: {},
    });
  } else {
    await db.bookmark.deleteMany({ where: { account, author: target.author, permlink: target.permlink } });
  }
  await markProfileDirty(account);
}

/** Which of the targets the account saved, keyed `author/permlink` (the viewer-state batch). One query by primary key. */
export async function savedStates(account: string, targets: readonly ContentTarget[]): Promise<Record<string, boolean>> {
  const rows = await getDb().$queryRaw<{ author: string; permlink: string }[]>`
    SELECT b.author, b.permlink FROM bookmark b
    JOIN unnest(${targets.map(({ author }) => author)}::text[], ${targets.map(({ permlink }) => permlink)}::text[]) AS k(author, permlink)
      ON b.author = k.author AND b.permlink = k.permlink
    WHERE b.account = ${account}`;
  return markedStatesOf(targets, rows);
}

export type SavedPageResult = { status: "not-logged-in" } | { status: "ok"; page: PostFeedPage };

/**
 * One page of the logged-in user's saved posts, newest save first, after `cursor` (the shared
 * marked-list keyset, src/domain/post/marked-posts.data.ts, by the (account, created_at) index).
 */
export async function getSavedPage(cursor: string | null): Promise<SavedPageResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const rows = await getDb().bookmark.findMany(markedQuery(session.account, cursor));
  return { status: "ok", page: await markedPage(rows) };
}

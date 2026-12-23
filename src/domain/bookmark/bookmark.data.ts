import "server-only";

import { connection } from "next/server";

import { contentKey, type ContentTarget } from "@/domain/content/content";
import { markProfileDirty } from "@/domain/interest-profile/interest-profile.data";
import type { PostFeedPage } from "@/domain/post/post";
import { getPostSummariesByKeys } from "@/domain/post/post.data";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";

import { decodeSavedCursor, encodeSavedCursor, SAVED_PAGE_SIZE } from "./bookmark";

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
  const saved = new Set(rows.map((row) => contentKey(row.author, row.permlink)));
  return Object.fromEntries(targets.map(({ author, permlink }) => [contentKey(author, permlink), saved.has(contentKey(author, permlink))]));
}

export type SavedPageResult = { status: "not-logged-in" } | { status: "ok"; page: PostFeedPage };

/**
 * One page of the logged-in user's saved posts, newest save first, after `cursor`: keyset on
 * (created_at, author, permlink) by the (account, created_at) index, then the cards by key
 * (`getPostSummariesByKeys`: the mirror, else the post's cached page). A saved post that was
 * deleted since is left out.
 */
export async function getSavedPage(cursor: string | null): Promise<SavedPageResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const after = decodeSavedCursor(cursor);
  const rows = await getDb().bookmark.findMany({
    where: {
      account: session.account,
      ...(after
        ? {
            OR: [
              { createdAt: { lt: new Date(after.savedAt) } },
              { createdAt: new Date(after.savedAt), author: { gt: after.author } },
              { createdAt: new Date(after.savedAt), author: after.author, permlink: { gt: after.permlink } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { author: "asc" }, { permlink: "asc" }],
    take: SAVED_PAGE_SIZE + 1,
    select: { author: true, permlink: true, createdAt: true },
  });
  const page = rows.slice(0, SAVED_PAGE_SIZE);
  const asOf = new Date();
  const posts = await getPostSummariesByKeys(page, asOf);
  const last = page.at(-1);
  return {
    status: "ok",
    page: {
      posts,
      nextCursor:
        rows.length > SAVED_PAGE_SIZE && last
          ? encodeSavedCursor({ savedAt: last.createdAt.toISOString(), author: last.author, permlink: last.permlink })
          : null,
      asOf: asOf.toISOString(),
    },
  };
}

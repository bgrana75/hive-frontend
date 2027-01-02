import "server-only";

import { connection } from "next/server";

import { markedPage, markedQuery } from "@/domain/post/marked-posts.data";
import type { PostFeedPage } from "@/domain/post/post";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";

/** The Not interested page's read, with the session (apart from not-interested.data.ts, which jobs reach without one). */

export type NotInterestedPageResult = { status: "not-logged-in" } | { status: "ok"; page: PostFeedPage };

/** One page of the logged-in user's "Not interested" posts, newest mark first, after `cursor` (the shared marked-list keyset). */
export async function getNotInterestedPage(cursor: string | null): Promise<NotInterestedPageResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const rows = await getDb().notInterested.findMany(markedQuery(session.account, cursor));
  return { status: "ok", page: await markedPage(rows) };
}

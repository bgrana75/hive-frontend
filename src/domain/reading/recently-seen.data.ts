import "server-only";

import { connection } from "next/server";

import type { PostFeedPage } from "@/domain/post/post";
import { getPostSummariesByIds } from "@/domain/post/post.data";
import { getSession } from "@/domain/session/session.data";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import { getPersonalise } from "./reading.data";
import { decodeRecentlySeenCursor, encodeRecentlySeenCursor, RECENTLY_SEEN, recentlySeenSince } from "./recently-seen";

/**
 * The "Recently seen" DAL (rules in recently-seen.ts). Per user and never cached across requests:
 * the account is the session's, nothing is logged. Reads our database only.
 */

export type RecentlySeenResult = { status: "not-logged-in" } | { status: "off" } | { status: "ok"; page: PostFeedPage };

/**
 * One page of the posts the session's account was shown in the last RECENTLY_SEEN.days, newest
 * sighting first, each post once, after `cursor`: the account's impressions by the
 * (account, created_at) index, grouped per post, keyset on (last sighting, author, permlink) and
 * bounded by the list's clock; only the page's rows are then matched to the mirror. The cards come
 * by id with the feeds' public rule (`getPostSummariesByIds`), so a post no longer public (or no
 * longer mirrored) is left out and the page may be shorter. `off`: personalisation is off, the
 * page lists nothing.
 */
export async function getRecentlySeenPage(cursor: string | null): Promise<RecentlySeenResult> {
  await connection();
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  if (!(await getPersonalise(session.account))) return { status: "off" };
  const after = decodeRecentlySeenCursor(cursor);
  const asOf = after ? new Date(after.asOf) : new Date();
  const keyset = after
    ? Prisma.sql`HAVING (max(e.created_at), e.author, e.permlink) < (${new Date(after.shownAt)}::timestamptz, ${after.author}, ${after.permlink})`
    : Prisma.empty;
  const rows = await getDb().$queryRaw<{ author: string; permlink: string; shown_at: Date; id: number | null }[]>`
    SELECT s.author, s.permlink, s.shown_at, c.id
    FROM (
      SELECT e.author, e.permlink, max(e.created_at) AS shown_at
      FROM reading_event e
      WHERE e.account = ${session.account} AND e.kind = 'impression'
        AND e.created_at > ${recentlySeenSince(asOf)} AND e.created_at <= ${asOf}
      GROUP BY e.author, e.permlink
      ${keyset}
      ORDER BY shown_at DESC, e.author DESC, e.permlink DESC
      LIMIT ${RECENTLY_SEEN.pageSize + 1}
    ) s
    LEFT JOIN content c ON c.author = s.author AND c.permlink = s.permlink
    ORDER BY s.shown_at DESC, s.author DESC, s.permlink DESC`;
  const page = rows.slice(0, RECENTLY_SEEN.pageSize);
  const last = page.at(-1);
  return {
    status: "ok",
    page: {
      posts: await getPostSummariesByIds(
        page.flatMap(({ id }) => (id === null ? [] : [id])),
        asOf,
      ),
      nextCursor:
        rows.length > RECENTLY_SEEN.pageSize && last
          ? encodeRecentlySeenCursor({ asOf: asOf.toISOString(), shownAt: last.shown_at.toISOString(), author: last.author, permlink: last.permlink })
          : null,
      asOf: asOf.toISOString(),
    },
  };
}

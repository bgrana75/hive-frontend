import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { getDb } from "@/server/db";

import { toCommunitySummary } from "./community.data";
import type { CommunitySummary } from "./community";
import { COMMUNITY_SEARCH_LIMIT, normaliseCommunityQuery } from "./community-search";

/**
 * Finding a community by name or title, for the post composer's "Post to" picker. Reads our
 * community mirror (a few thousand rows; `community.data.ts` keeps it in sync), never HafSQL.
 * A blank query gives the most subscribed communities. Cached across requests per query for a few
 * minutes (communities re-sync every 6 hours), so typing does not turn into a query per keystroke
 * for common prefixes. NSFW communities are included: someone may post there on purpose.
 */
export async function searchCommunities(query: string): Promise<CommunitySummary[]> {
  await connection();
  return cachedSearch(normaliseCommunityQuery(query));
}

async function cachedSearch(query: string): Promise<CommunitySummary[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("communities");
  const rows = await getDb().community.findMany({
    where:
      query === ""
        ? {}
        : { OR: [{ title: { contains: query, mode: "insensitive" } }, { name: { startsWith: query } }, { about: { contains: query, mode: "insensitive" } }] },
    orderBy: [{ subscribers: "desc" }, { name: "asc" }],
    take: COMMUNITY_SEARCH_LIMIT,
    select: { name: true, title: true, subscribers: true },
  });
  return rows.map(toCommunitySummary);
}

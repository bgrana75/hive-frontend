import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { directoryQuery } from "@/domain/community/community";
import { getCommunityDirectory } from "@/domain/community/community.data";
import { HOT_INPUT_COLUMNS, toHotCandidate, type HotInputRow } from "@/domain/feed/hot-inputs.data";
import { ALL_POSTS, type PostScope } from "@/domain/post/post";
import { IS_PUBLIC_POST, POSTS_CACHE_TAG, POSTS_WITH_COMMUNITY, getPostSummariesByIds, scopeFilter } from "@/domain/post/post.data";
import { findTopics } from "@/domain/post/topic-directory.data";
import type { RateLimitBucket } from "@/domain/rate-limit/rate-limit";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import { IS_PUBLIC_SNAP, SNAPS_CACHE_TAG, snapSummariesByIds } from "@/domain/snap/snap.data";
import { findPeople } from "@/domain/user/user-directory.data";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { expectedRefusal } from "@/server/refusal";

import {
  orderSearchResults,
  pageOfList,
  SEARCH_ALL_LIMITS,
  SEARCH_CANDIDATE_LIMIT,
  SEARCH_LIST_LIMIT,
  SEARCH_PAGE_SIZE,
  SEARCH_RANKING,
  SUGGESTION_LIMITS,
  type CommunitySearchPage,
  type PeopleSearchPage,
  type PostSearchPage,
  type SearchCandidate,
  type SearchSort,
  type SearchSuggestions,
  type SnapSearchPage,
  type TopicSearchPage,
} from "./search";

/**
 * The search DAL. It owns one query shape, "mirrored content matching a text", and leaves every
 * rule to the entity it searches: the public-post and public-snap rules (IS_PUBLIC_POST,
 * IS_PUBLIC_SNAP), the post scope (`scopeFilter`, the extension point for searching inside a
 * community or topic later), the ranking inputs (HOT_INPUT_COLUMNS), the cards (`getPostSummariesByIds`,
 * `snapSummariesByIds`), the communities directory, people (`findPeople`) and topics (`findTopics`).
 *
 * Posts and snaps: our mirror only (the last RETENTION_DAYS), never the public HafSQL node (it is
 * shared and has no text index). The text is matched by the GIN index on `content.search_vector`
 * with `websearch_to_tsquery('simple', search_fold($text))`: quotes for phrases, `-word` to
 * exclude, `or`; the text is always a bound parameter.
 *
 * Caching (CLAUDE.md §4): one candidate snapshot per (kind, text, scope), revalidated every minute
 * and dropped after 5 minutes (so arbitrary texts cannot pile up in memory), serves both sorts and
 * every page; each page's cards are cached the same way. Abuse: every results page and suggestion
 * request counts against a per-account or per-IP limit (`search`, `searchSuggest`) before any read;
 * the text is never logged.
 */

const SEARCH_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 300 } as const;
export const SEARCH_CACHE_TAG = "search";

/** `c.search_vector` against the text: the match (GIN index) and the relevance. */
function textMatch(text: string) {
  const query = Prisma.sql`websearch_to_tsquery('simple', search_fold(${text}))`;
  return {
    where: Prisma.sql`c.search_vector @@ ${query}`,
    rank: Prisma.sql`ts_rank_cd(${SEARCH_RANKING.weights}::float4[], c.search_vector, ${query}, ${SEARCH_RANKING.normalization}::int)`,
  };
}

type CandidateRow = HotInputRow & { text_rank: number };

interface CandidateSnapshot {
  asOf: string;
  candidates: SearchCandidate[];
}

/**
 * The newest SEARCH_CANDIDATE_LIMIT matches with their ranking inputs (no bodies). The inner query
 * finds them through the index (no vector is read: a GIN match on a tsvector needs no recheck); the
 * outer computes `ts_rank_cd` and the ranking inputs for the rows kept only.
 */
async function readCandidates(from: Prisma.Sql, publicRule: Prisma.Sql, narrowedBy: Prisma.Sql, text: string): Promise<CandidateSnapshot> {
  const asOf = new Date();
  const match = textMatch(text);
  const rows = await getDb().$queryRaw<CandidateRow[]>`
    SELECT ${HOT_INPUT_COLUMNS}, ${match.rank} AS text_rank
    FROM (
      SELECT c.id FROM ${from}
      WHERE ${publicRule} ${narrowedBy} AND ${match.where}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ${SEARCH_CANDIDATE_LIMIT}
    ) hit
    JOIN content c ON c.id = hit.id`;
  return { asOf: asOf.toISOString(), candidates: rows.map((row) => ({ ...toHotCandidate(row), textRank: Number(row.text_rank) })) };
}

async function postCandidates(text: string, scope: PostScope): Promise<CandidateSnapshot> {
  "use cache";
  cacheLife(SEARCH_CACHE_LIFE);
  cacheTag(SEARCH_CACHE_TAG, POSTS_CACHE_TAG);
  return readCandidates(POSTS_WITH_COMMUNITY, IS_PUBLIC_POST, scopeFilter(scope), text);
}

async function snapCandidates(text: string): Promise<CandidateSnapshot> {
  "use cache";
  cacheLife(SEARCH_CACHE_LIFE);
  cacheTag(SEARCH_CACHE_TAG, SNAPS_CACHE_TAG);
  return readCandidates(Prisma.sql`content c`, IS_PUBLIC_SNAP, Prisma.empty, text);
}

async function cachedPostPage(text: string, sort: SearchSort, page: number, scope: PostScope, size: number): Promise<PostSearchPage> {
  "use cache";
  cacheLife(SEARCH_CACHE_LIFE);
  cacheTag(SEARCH_CACHE_TAG, POSTS_CACHE_TAG);
  const snapshot = await postCandidates(text, scope);
  const asOf = new Date(snapshot.asOf);
  const slice = pageOfList(orderSearchResults(snapshot.candidates, sort, asOf), page, size);
  return { items: await getPostSummariesByIds(slice.items, asOf), page, hasNext: slice.hasNext, asOf: snapshot.asOf };
}

async function cachedSnapPage(text: string, sort: SearchSort, page: number, size: number): Promise<SnapSearchPage> {
  "use cache";
  cacheLife(SEARCH_CACHE_LIFE);
  cacheTag(SEARCH_CACHE_TAG, SNAPS_CACHE_TAG);
  const snapshot = await snapCandidates(text);
  const asOf = new Date(snapshot.asOf);
  const slice = pageOfList(orderSearchResults(snapshot.candidates, sort, asOf), page, size);
  return { items: await snapSummariesByIds(slice.items, asOf), page, hasNext: slice.hasNext, asOf: snapshot.asOf };
}

// ---------------------------------------------------------------------------------------------
// Public reads. `text` is a parsed query (`searchQueryOf`); pages are parsed (`parseSearchPage`).

/** Counts one search against the requester's limit. False when they are over it: show the refusal, read nothing. */
export async function allowSearch(bucket: Extract<RateLimitBucket, "search" | "searchSuggest">): Promise<boolean> {
  await connection();
  return (await hitRequesterRateLimit(bucket)).allowed;
}

/** Public posts matching `text` in `scope` (home = every post), one page. */
export async function searchPosts(text: string, sort: SearchSort, page: number, scope: PostScope = ALL_POSTS, size: number = SEARCH_PAGE_SIZE): Promise<PostSearchPage> {
  await connection();
  return cachedPostPage(text, sort, page, scope, size);
}

/** Public snaps matching `text`, one page. */
export async function searchSnaps(text: string, sort: SearchSort, page: number, size: number = SEARCH_PAGE_SIZE): Promise<SnapSearchPage> {
  await connection();
  return cachedSnapPage(text, sort, page, size);
}

/** Communities by name or title: the directory's own search (same filter, order, NSFW rule). */
export async function searchCommunities(text: string, page: number, size: number = SEARCH_PAGE_SIZE): Promise<CommunitySearchPage> {
  await connection();
  const result = await getCommunityDirectory(directoryQuery(text), page, size);
  return { items: result.communities, page, hasNext: result.hasNext, asOf: new Date().toISOString() };
}

/** People by name, name prefix or display name (`findPeople`), one page. */
export async function searchPeople(text: string, page: number, size: number = SEARCH_PAGE_SIZE): Promise<PeopleSearchPage> {
  await connection();
  let people: Awaited<ReturnType<typeof findPeople>>;
  try {
    people = await findPeople(text, SEARCH_LIST_LIMIT);
  } catch (error) {
    // Nothing could be read now (an expected refusal): an empty page that says so, nothing thrown.
    if (expectedRefusal(error) === null) throw error;
    return { items: [], page, hasNext: false, asOf: new Date().toISOString(), degraded: "refused" };
  }
  const slice = pageOfList(people, page, size);
  return { items: slice.items, page, hasNext: slice.hasNext, asOf: new Date().toISOString() };
}

/** Topics (tags) matching `text`, with post counts, one page. */
export async function searchTopics(text: string, page: number, size: number = SEARCH_PAGE_SIZE): Promise<TopicSearchPage> {
  await connection();
  const slice = pageOfList(await findTopics(text, SEARCH_LIST_LIMIT), page, size);
  return { items: slice.items, page, hasNext: slice.hasNext, asOf: new Date().toISOString() };
}

/** The "All" tab's sections: the first few of each kind (SEARCH_ALL_LIMITS). */
export const searchAllSection = {
  posts: (text: string) => searchPosts(text, "relevant", 1, ALL_POSTS, SEARCH_ALL_LIMITS.posts),
  snaps: (text: string) => searchSnaps(text, "relevant", 1, SEARCH_ALL_LIMITS.snaps),
  communities: (text: string) => searchCommunities(text, 1, SEARCH_ALL_LIMITS.communities),
  people: (text: string) => searchPeople(text, 1, SEARCH_ALL_LIMITS.people),
  topics: (text: string) => searchTopics(text, 1, SEARCH_ALL_LIMITS.topics),
} as const;

/**
 * What the header suggests for a typed text: a few communities, people and topics (each source
 * failing on its own leaves its group empty, never the others). Posts are not suggested: the box
 * offers "Search posts for …" instead, which opens the results page.
 */
export async function getSearchSuggestions(text: string): Promise<SearchSuggestions> {
  const [communities, people, topics] = await Promise.all([
    getCommunityDirectory(directoryQuery(text), 1, SUGGESTION_LIMITS.communities)
      .then(({ communities: found }) => found.map(({ name, title, url, avatarUrl, subscribers }) => ({ name, title, url, avatarUrl, subscribers })))
      .catch(() => []),
    findPeople(text, SUGGESTION_LIMITS.people).catch(() => []),
    findTopics(text, SUGGESTION_LIMITS.topics).catch(() => []),
  ]);
  return { communities, people, topics };
}

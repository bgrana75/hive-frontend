/** Rules of the community search (the composer's picker). Pure; the DAL is `community-search.data.ts`. */

/** Results per search. */
export const COMMUNITY_SEARCH_LIMIT = 8;
/** Longest query kept. */
export const COMMUNITY_QUERY_MAX_LENGTH = 50;

/** A typed query as the search uses it (and caches it): trimmed, lower case, inner spaces collapsed, cut. */
export function normaliseCommunityQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, COMMUNITY_QUERY_MAX_LENGTH);
}

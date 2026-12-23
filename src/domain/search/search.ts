import { isHiveFrontendUrl, localPathOfHiveUrl, routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { CommunityDetail, CommunitySummary } from "@/domain/community/community";
import { topicOf } from "@/domain/content/content";
import { isAccountName, isCommunityName } from "@/domain/content/hive-identifiers";
import { capPage, explainHot, START_CAP_CURSOR, type HotInputs } from "@/domain/feed/feed";
import type { PostSummary } from "@/domain/post/post";
import type { TopicResult } from "@/domain/post/topic-directory";
import type { SnapSummary } from "@/domain/snap/snap";
import type { PersonResult } from "@/domain/user/user-directory";

/**
 * Search: what a query is, the result tabs and sorts, direct jumps, and the ranking of posts and
 * snaps. Pure; runs on the server and in the browser. The DAL is `search.data.ts`; the text index
 * is the `content.search_vector` column (prisma/migrations/20261224080000_content_search).
 *
 * EVERY search weight and limit is a named constant here, so tuning is a one-file edit. Never
 * payout, votes, reputation or stake (CLAUDE.md §6): relevance, freshness and the Hot quality
 * signal (likes, human repliers) with its penalties.
 */

// ---------------------------------------------------------------------------------------------
// The query

/** Shorter queries are refused: too broad to rank, and cheap to abuse. */
export const SEARCH_QUERY_MIN_LENGTH = 2;
/** Longer queries are cut to this many characters. */
export const SEARCH_QUERY_MAX_LENGTH = 100;

export type SearchQuery = { status: "ok"; text: string } | { status: "empty" } | { status: "too-short"; text: string };

/**
 * The query from an untrusted value (the `q` search param, the box): control characters dropped,
 * spaces collapsed, trimmed, cut to SEARCH_QUERY_MAX_LENGTH characters. Never interpreted as HTML
 * or SQL: it is shown as text and sent to the database as a parameter.
 */
export function searchQueryOf(value: unknown): SearchQuery {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return { status: "empty" };
  const text = [...raw.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, SEARCH_QUERY_MAX_LENGTH).join("").trim();
  if (text === "") return { status: "empty" };
  if ([...text].length < SEARCH_QUERY_MIN_LENGTH) return { status: "too-short", text };
  return { status: "ok", text };
}

// ---------------------------------------------------------------------------------------------
// Tabs, sorts, pages

/** The result tabs, in order, as they appear in the URL (`?type=posts`). The first is the default. */
export const SEARCH_TYPES = ["all", "posts", "snaps", "communities", "people", "topics"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const parseSearchType = (value: unknown): SearchType =>
  typeof value === "string" && (SEARCH_TYPES as readonly string[]).includes(value) ? (value as SearchType) : SEARCH_TYPES[0];

/** Post and snap orders (`?sort=newest`). The first is the default. */
export const SEARCH_SORTS = ["relevant", "newest"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export const parseSearchSort = (value: unknown): SearchSort =>
  typeof value === "string" && (SEARCH_SORTS as readonly string[]).includes(value) ? (value as SearchSort) : SEARCH_SORTS[0];

/** Results per page on a tab. */
export const SEARCH_PAGE_SIZE = 20;
/** Highest page number accepted (SEARCH_CANDIDATE_LIMIT / SEARCH_PAGE_SIZE). */
export const SEARCH_MAX_PAGE = 50;

/** The page from an untrusted value: a whole number from 1 to SEARCH_MAX_PAGE, else 1. */
export function parseSearchPage(value: unknown): number {
  const page = typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : 1;
  return page >= 1 && page <= SEARCH_MAX_PAGE ? page : 1;
}

/** How many of each kind the "All" tab shows before its "See all" link. */
export const SEARCH_ALL_LIMITS = { posts: 3, snaps: 3, communities: 4, people: 4, topics: 6 } as const;
/** How many of each kind the header's suggestions show. */
export const SUGGESTION_LIMITS = { communities: 3, people: 4, topics: 3 } as const;
/** Most communities, people and topics a tab pages through (they are short lists). */
export const SEARCH_LIST_LIMIT = 60;

// ---------------------------------------------------------------------------------------------
// Direct jumps: a query that names one page

export type DirectJump =
  | { kind: "profile"; path: string; account: string }
  | { kind: "topic"; path: string; tag: string }
  | { kind: "community"; path: string; name: string }
  | { kind: "url"; path: string };

/**
 * The page a query names, or null: `@name` → the profile, `#tag` → the topic, `hive-NNN` → the
 * community, a Hive post / profile / community URL from any front-end (HIVE_FRONTEND_HOSTS) or from
 * this site → our page for it. The header box goes there instead of searching; the results page
 * offers it as its first link.
 */
export function directJumpOf(text: string): DirectJump | null {
  const value = text.trim();
  const account = /^@([A-Za-z0-9.-]+)$/.exec(value)?.[1]?.toLowerCase();
  if (account !== undefined) return isAccountName(account) ? { kind: "profile", path: routes.user(account), account } : null;
  if (/^#\S+$/.test(value)) {
    const tag = topicOf(value);
    return tag ? { kind: "topic", path: routes.topic(tag), tag } : null;
  }
  if (isCommunityName(value.toLowerCase())) return { kind: "community", path: routes.community(value.toLowerCase()), name: value.toLowerCase() };
  if (!/^https?:\/\//i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!isHiveFrontendUrl(url) && url.origin !== SITE.url) return null;
  const path = localPathOfHiveUrl(url.pathname, url.hash);
  return path ? { kind: "url", path } : null;
}

// ---------------------------------------------------------------------------------------------
// Ranking posts and snaps

export const SEARCH_RANKING = {
  /**
   * `ts_rank_cd` weights for the document's parts, in Postgres's {D, C, B, A} order: the body (D),
   * unused (C), the tags (B), the title (A). A word in the title counts ten times one in the body.
   */
  weights: [0.1, 0.2, 0.4, 1.0],
  /** `ts_rank_cd` normalisation 32: rank / (rank + 1), so relevance is in [0, 1). */
  normalization: 32,
  /** freshness = 0.5 ^ (age_hours / halfLifeHours): a week, gentler than Hot's 36 h, because the reader asked for the words. */
  halfLifeHours: 168,
} as const;

/**
 * Matches read per query before ranking: the newest this many. A word in most posts ("hive") then
 * ranks within the latest matches only, which bounds the work per query; a specific query has
 * fewer matches and is ranked whole.
 */
export const SEARCH_CANDIDATE_LIMIT = 1_000;

/** A post or snap matching the query: its ranking inputs (feed.ts HotInputs) and its text relevance. */
export interface SearchCandidate extends HotInputs {
  id: number;
  author: string;
  /** `ts_rank_cd` with SEARCH_RANKING weights and normalisation, in [0, 1). */
  textRank: number;
}

export interface SearchScore {
  relevance: number;
  quality: number;
  penalty: number;
  freshness: number;
  score: number;
}

/**
 * score = relevance × quality × penalty × freshness. Quality (1 + ln(1 + engagement): likes and
 * human repliers) and the penalties (series, templated, automated author, chat) are Hot's own
 * (`explainHot`), so a search never ranks by anything the feed does not; freshness halves every
 * SEARCH_RANKING.halfLifeHours.
 */
export function explainSearchScore(candidate: SearchCandidate, asOf: Date): SearchScore {
  const { quality, penalty } = explainHot(candidate, asOf);
  const ageHours = Math.max(0, (asOf.getTime() - candidate.createdAt.getTime()) / 3_600_000);
  const freshness = 0.5 ** (ageHours / SEARCH_RANKING.halfLifeHours);
  const relevance = Math.max(0, candidate.textRank);
  return { relevance, quality, penalty, freshness, score: relevance * quality * penalty * freshness };
}

/**
 * The candidates' ids in result order. Relevant: by score (newer id first on ties), then the feed's
 * per-author cap (`capPage`, CAPS.perAuthor in any CAPS.window; communities are not capped), so one
 * prolific author cannot fill a page. Newest: newest first, no cap (as the New feed).
 */
export function orderSearchResults(candidates: readonly SearchCandidate[], sort: SearchSort, asOf: Date): number[] {
  if (sort === "newest") {
    return [...candidates].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id).map(({ id }) => id);
  }
  const ranked = candidates
    .map((candidate) => ({ id: candidate.id, score: explainSearchScore(candidate, asOf).score }))
    .sort((a, b) => b.score - a.score || b.id - a.id);
  const keys = new Map(candidates.map(({ id, author }) => [id, { author, community: null }]));
  return capPage(ranked, keys, START_CAP_CURSOR, ranked.length).items.map(({ id }) => id);
}

/** One page of an ordered list (1-based), and whether another follows. */
export function pageOfList<T>(items: readonly T[], page: number, size: number = SEARCH_PAGE_SIZE): { items: T[]; hasNext: boolean } {
  const start = (page - 1) * size;
  return { items: items.slice(start, start + size), hasNext: items.length > start + size };
}

// ---------------------------------------------------------------------------------------------
// DTOs

/** One page of a result tab. */
export interface SearchPage<T> {
  items: T[];
  /** 1-based. */
  page: number;
  hasNext: boolean;
  /** ISO time the results were computed at: the reference for time labels and payout state. */
  asOf: string;
}

export type PostSearchPage = SearchPage<PostSummary>;
export type SnapSearchPage = SearchPage<SnapSummary>;
export type CommunitySearchPage = SearchPage<CommunityDetail>;
export type PeopleSearchPage = SearchPage<PersonResult>;
export type TopicSearchPage = SearchPage<TopicResult>;

/** What the header's search box suggests while typing. */
export interface SearchSuggestions {
  communities: CommunitySummary[];
  people: PersonResult[];
  topics: TopicResult[];
}

/** Why a search could not run. */
export type SearchRefusal = "rate-limited";

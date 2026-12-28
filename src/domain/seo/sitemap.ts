import type { MetadataRoute } from "next";

import { LEGAL, LEGAL_DOCUMENTS, legalPath } from "@/config/legal";
import { absoluteUrl, routes } from "@/config/routes";

import { languageAlternates } from "./alternates";

/**
 * The sitemaps (docs/SEO.md "Sitemaps"): which child sitemaps exist, how a row becomes an entry, and
 * the index's XML. Pure; the rows come from `sitemap.data.ts` (our mirror only, never HafSQL), the
 * routes are src/app/sitemap.xml (the index) and src/app/sitemaps/sitemap.ts (the children).
 *
 * Children: `static` (the landing pages, with their language alternates), `communities` and
 * `profiles` (those with public posts in the mirror), `topics` (tags on at least TOPIC_MIN_POSTS
 * public posts), and `posts-<n>` (public posts, newest first, POSTS_PER_SITEMAP each). Snaps are not
 * listed: a snap is at most 280 characters, often a one-liner or a bot's, and the timeline that
 * gathers them (`/snaps`) is; their pages stay reachable by links.
 */

/** Google's limit is 50,000 URLs and 50 MB per file; posts are split smaller so each file stays light (~1.5 MB). */
export const POSTS_PER_SITEMAP = 10_000;
/** At most this many post sitemaps (100,000 posts); the mirror holds 30 days, far fewer today. */
export const MAX_POST_SITEMAPS = 10;
/** Rows read for a one-file child (communities, topics, profiles): Google's per-file limit. */
export const MAX_URLS_PER_SITEMAP = 50_000;
/** A topic page is listed when at least this many public posts in the mirror carry the tag. */
export const TOPIC_MIN_POSTS = 5;

export const SINGLE_SITEMAPS = ["static", "communities", "topics", "profiles"] as const;
export type SingleSitemap = (typeof SINGLE_SITEMAPS)[number];
export type SitemapId = { kind: SingleSitemap } | { kind: "posts"; chunk: number };

const postsId = (chunk: number) => `posts-${chunk}`;

/** Every child id a route may serve (`generateSitemaps`): the single ones and every possible posts chunk. */
export const ALL_SITEMAP_IDS: readonly string[] = [...SINGLE_SITEMAPS, ...Array.from({ length: MAX_POST_SITEMAPS }, (_, chunk) => postsId(chunk))];

/** The child ids the index lists for this many public posts: the single ones and the posts chunks that hold any. */
export function listedSitemapIds(posts: number): string[] {
  const chunks = Math.min(MAX_POST_SITEMAPS, Math.ceil(Math.max(0, posts) / POSTS_PER_SITEMAP));
  return [...SINGLE_SITEMAPS, ...Array.from({ length: chunks }, (_, chunk) => postsId(chunk))];
}

/** A child id parsed, or null for anything ALL_SITEMAP_IDS does not hold. */
export function parseSitemapId(id: string): SitemapId | null {
  if ((SINGLE_SITEMAPS as readonly string[]).includes(id)) return { kind: id as SingleSitemap };
  const match = /^posts-(\d{1,2})$/.exec(id);
  if (!match) return null;
  const chunk = Number(match[1]);
  return chunk < MAX_POST_SITEMAPS ? { kind: "posts", chunk } : null;
}

/** When the landing pages last changed: the newest public post, video post and snap in the mirror (null when none). */
export interface LandingActivity {
  posts: string | null;
  videos: string | null;
  snaps: string | null;
}

type Entry = MetadataRoute.Sitemap[number];
const lastModified = (iso: string | null) => (iso === null ? {} : { lastModified: iso });

/** A landing page's entry: its unprefixed URL with every language form as an alternate. */
const landing = (path: string, changed: string | null): Entry => ({
  url: absoluteUrl(path),
  ...lastModified(changed),
  alternates: { languages: languageAlternates(path) },
});

/** The `static` child: home, Snaps, Videos, Shorts, the communities directory, the governance pages, and the privacy notice and terms (dated by their effective date). */
export function landingEntries(activity: LandingActivity): MetadataRoute.Sitemap {
  return [
    landing(routes.home(), activity.posts),
    landing(routes.snaps(), activity.snaps),
    landing(routes.videos(), activity.videos),
    // Shorts are 3Speak's list, not our mirror: no date of our own to give.
    landing(routes.shorts(), null),
    landing(routes.communities(), activity.posts),
    // Governance lists come from the chain, not our mirror: no date of our own.
    landing(routes.witnesses(), null),
    landing(routes.proposals(), null),
    ...LEGAL_DOCUMENTS.map((document) => landing(legalPath(document), `${LEGAL.effectiveDate}T00:00:00.000Z`)),
  ];
}

export const communityEntry = (row: { name: string; lastPostAt: string }): Entry => ({ url: absoluteUrl(routes.community(row.name)), lastModified: row.lastPostAt });
export const topicEntry = (row: { tag: string; lastPostAt: string }): Entry => ({ url: absoluteUrl(routes.topic(row.tag)), lastModified: row.lastPostAt });
export const profileEntry = (row: { account: string; lastPostAt: string }): Entry => ({ url: absoluteUrl(routes.user(row.account)), lastModified: row.lastPostAt });
/** A post's entry: last modified when it was last edited, else when it was published. */
export const postEntry = (row: { author: string; permlink: string; createdAt: string; editedAt: string | null }): Entry => ({
  url: absoluteUrl(routes.post(row.author, row.permlink)),
  lastModified: row.editedAt ?? row.createdAt,
});

const escapeXml = (text: string) =>
  text.replace(/[<>&'"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[char] ?? char);

/** The sitemap index document listing these child ids. */
export function sitemapIndexXml(ids: readonly string[]): string {
  const items = ids.map((id) => `<sitemap><loc>${escapeXml(absoluteUrl(routes.sitemap(id)))}</loc></sitemap>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</sitemapindex>\n`;
}

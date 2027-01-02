import type { MetadataRoute } from "next";

import { absoluteUrl, API_PREFIX, DEV_PREFIX, prefixedPath, routes } from "@/config/routes";
import type { ProfileList, ProfileTab } from "@/domain/user/profile-tabs";
import { LOCALES } from "@/i18n/locales";

/**
 * Whether search engines may index the site, and what that means for headers and robots.txt
 * (docs/SEO.md). Pure; the switch itself is `SEARCH_INDEXING_ENABLED` (src/config/env.ts), read by
 * the proxy and src/app/robots.ts and passed in here.
 *
 * Off (today): every page answers `X-Robots-Tag: noindex, nofollow`, and robots.txt ALLOWS crawling
 * and names no sitemap. Allowing is deliberate: a robots.txt Disallow would stop crawlers from
 * fetching a page, so they would never see its noindex header, and a URL they learn from a link
 * elsewhere could still be listed ("indexed, though blocked by robots.txt"). Crawlable + noindex is
 * the one combination that keeps every URL out of the index.
 * On: the header goes; each page's own metadata decides (per-user and thin pages carry
 * `robots: noindex`), and robots.txt names the sitemap index and the paths not worth crawling.
 */

export const ROBOTS_HEADER = "X-Robots-Tag";
export const NOINDEX = "noindex, nofollow";

/** The `X-Robots-Tag` value every page gets, or null when the switch is on and pages decide themselves. */
export const robotsHeaderOf = (indexingEnabled: boolean): string | null => (indexingEnabled ? null : NOINDEX);

/**
 * Paths crawlers need not fetch once indexing is on: API routes, developer pages, and per-user pages
 * no public page links to (settings, the composer, search results, saved, recently seen and "not interested" posts, drafts, notifications, your
 * own wallet, the Following / For you entries and tabs). Pages that public pages DO link to (login,
 * a profile's wallet, followers lists) are not blocked: they carry noindex in their metadata, which
 * a crawler can only read if it may fetch them.
 */
const PAGE_PATHS_NOT_CRAWLED: readonly string[] = [
  DEV_PREFIX,
  routes.settings(),
  routes.createPost(),
  routes.search(),
  routes.saved(),
  routes.recentlySeen(),
  routes.notInterested(),
  routes.drafts(),
  routes.alerts(),
  routes.wallet(),
  routes.forYou(),
  routes.following(),
  routes.postsFeed("following"),
  routes.postsFeed("for-you"),
];

/** Every Disallow line: API routes once, each page path unprefixed and with every language prefix. */
export const CRAWL_DISALLOWED: readonly string[] = [
  API_PREFIX,
  ...PAGE_PATHS_NOT_CRAWLED.flatMap((path) => [path, ...LOCALES.map((locale) => prefixedPath(path, locale))]),
];

/**
 * Heavy AI-training and bulk SEO crawlers, slowed (never blocked) once indexing is on (docs/SEO.md
 * "Slowed crawlers"): each gets its own robots.txt group with CRAWL_DELAY_SECONDS. Search engines
 * (Googlebot, Bingbot) and the AI assistants' live fetchers (OAI-SearchBot, ChatGPT-User,
 * Claude-SearchBot, Claude-User, PerplexityBot, ExaSearchBot) stay in `*`, undelayed. Adding or
 * removing a bot is one line here; Googlebot ignores Crawl-delay anyway.
 */
export const SLOWED_CRAWLERS: readonly string[] = [
  "ClaudeBot",
  "anthropic-ai",
  "GPTBot",
  "Amazonbot",
  "Bytespider",
  "CCBot",
  "meta-externalagent",
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "PetalBot",
  "RiverBot",
];
/** Seconds a slowed crawler waits between requests. */
export const CRAWL_DELAY_SECONDS = 5;

/** robots.txt for the switch's state (src/app/robots.ts renders it). */
export function robotsRules(indexingEnabled: boolean): MetadataRoute.Robots {
  if (!indexingEnabled) return { rules: { userAgent: "*", allow: "/" } };
  // A crawler obeys only the most specific group that names it, so each slowed group repeats the
  // `*` group's Allow / Disallow (built here from the same list) and adds its delay.
  const access = { allow: "/", disallow: [...CRAWL_DISALLOWED] };
  return {
    rules: [
      { userAgent: "*", ...access },
      ...SLOWED_CRAWLERS.map((userAgent) => ({ userAgent, ...access, disallow: [...access.disallow], crawlDelay: CRAWL_DELAY_SECONDS })),
    ],
    sitemap: absoluteUrl(routes.sitemapIndex()),
  };
}

/**
 * The profile sections search engines may index: the account's own writing (Posts, Snaps). Comments
 * repeat the threads they belong to; Likes, Communities, Governance, followers and following are lists of
 * other pages; the Wallet is numbers. Those carry noindex in their metadata, switch or not.
 */
const INDEXED_PROFILE_SECTIONS: readonly (ProfileTab | ProfileList)[] = ["posts", "snaps"];

export const isIndexedProfileSection = (section: ProfileTab | ProfileList): boolean => INDEXED_PROFILE_SECTIONS.includes(section);

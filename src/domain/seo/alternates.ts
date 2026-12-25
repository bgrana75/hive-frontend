import { absoluteUrl, localisedPath } from "@/config/routes";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/locales";

/**
 * Canonical URLs and language alternates (hreflang) for every indexable page: the ONE builder
 * (docs/SEO.md "Languages"). Pure. Pages call it through `seoAlternates` (src/components/seo), the
 * sitemaps directly.
 *
 * How the URLs behave (docs/I18N.md §2): an unprefixed URL is served in the reader's language
 * (cookie, else Accept-Language, else English). Crawlers send no Accept-Language and no cookie, so
 * they get English there. `/pt-BR/…` and `/es/…` always render in that language and are never
 * redirected. `/en/…` works too but is never advertised.
 *
 * Two kinds of page:
 * - `localised`: the site's own landing pages (home, Snaps, Videos, Shorts, the communities
 *   directory), whose words are ours and translated. Each language is its own URL: the canonical is
 *   the page's own language form (unprefixed for English), and the alternates list en and
 *   x-default = the unprefixed URL, pt-BR and es = their prefixed URLs.
 * - `content`: pages whose substance is what users wrote (posts, profiles, communities, topics).
 *   Only the buttons and labels around it are translated, so language versions would look like
 *   duplicates. One canonical, the unprefixed URL, from every language form; no alternates.
 *
 * Query variants (sorts, filters, views, pages: `?sort=new`, `?source=`, `?app=`, `?community=`,
 * `?joined=`, `?view=blog`, `?q=`, `?page=`) all show a subset or another order of the base page,
 * so every canonical drops the query (`canonicalPathOf`). A parameter that one day makes a page of
 * its own goes in OWN_PAGE_PARAMS.
 */

export type PageKind = "localised" | "content";

/** Query parameters that make a page of their own (kept in its canonical). None today. */
export const OWN_PAGE_PARAMS: readonly string[] = [];

/** A page path's canonical form: the path, with only the OWN_PAGE_PARAMS of its query. */
export function canonicalPathOf(path: string): string {
  const at = path.indexOf("?");
  if (at === -1) return path;
  const kept = new URLSearchParams([...new URLSearchParams(path.slice(at + 1))].filter(([key]) => OWN_PAGE_PARAMS.includes(key)));
  const query = kept.toString();
  return query ? `${path.slice(0, at)}?${query}` : path.slice(0, at);
}

/** hreflang → absolute URL for a localised page: every language, plus x-default (the unprefixed URL). */
export function languageAlternates(path: string): Record<string, string> {
  const base = canonicalPathOf(path);
  return {
    ...Object.fromEntries(LOCALES.map((locale) => [locale, absoluteUrl(localisedPath(base, locale))])),
    "x-default": absoluteUrl(localisedPath(base, DEFAULT_LOCALE)),
  };
}

export interface PageAlternates {
  canonical: string;
  languages?: Record<string, string>;
}

/** The canonical URL and alternates of a page at `path` (no language prefix) rendered in `locale`. */
export function alternatesFor(path: string, locale: Locale, kind: PageKind): PageAlternates {
  const base = canonicalPathOf(path);
  if (kind === "content") return { canonical: absoluteUrl(base) };
  return { canonical: absoluteUrl(localisedPath(base, locale)), languages: languageAlternates(base) };
}

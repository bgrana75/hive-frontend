# Search engines (SEO)

What is built so that, the day indexing is switched on, search engines can crawl and understand the
site. **Today the site is not indexable** and must stay so until the launch checklist (§7) is done.
Code: `src/domain/seo/` (pure rules and the sitemap DAL), `src/components/seo/` (the metadata helper
and the JSON-LD component), `src/app/robots.ts`, `src/app/sitemap.xml/route.ts`,
`src/app/sitemaps/sitemap.ts`.

## 1. The switch

`SEARCH_INDEXING_ENABLED` (`src/config/env.ts`, default `false`) is the one setting. A restart applies
it; robots.txt is rendered per request, so no rebuild is needed.

| | Off (today) | On |
|---|---|---|
| `X-Robots-Tag` on pages | `noindex, nofollow` on every page the proxy answers, every language form | none; each page's metadata decides |
| robots.txt | `Allow: /`, no sitemap | `Allow: /`, the Disallow list (§3), `Sitemap: https://hivebr.app/sitemap.xml` |
| 404s (proxy and global) | `noindex, nofollow` | `noindex, nofollow` (always) |
| Pages marked noindex in metadata (§5) | noindex | noindex |

**Why robots.txt allows everything while off.** A Disallow stops a crawler from fetching a page, so
it never sees the page's noindex header, and a URL it learns from a link elsewhere can still be listed
("indexed, though blocked by robots.txt"). Crawlable + noindex is the only combination that keeps
every URL out. The header is set by the proxy (`withIndexingHeader`, `src/proxy.ts`); the value is
`robotsHeaderOf` in `src/domain/seo/indexing.ts`.

**The web server's header.** Caddy on the server also sends `X-Robots-Tag: noindex, nofollow` on
every response (docs/SERVER.local.md). Once this code is deployed the app sends the same header itself,
so Caddy's copy can be removed at any time; it must be removed at launch, or the switch has no effect.
Sitemaps, robots.txt and `/api/*` are outside the proxy and carry no header from the app (none of them
is a page; robots.txt keeps crawlers off `/api/` once on).

## 2. Sitemaps

`/sitemap.xml` is the index (a Route Handler: Next's `generateSitemaps` writes no index). It lists the
children `/sitemaps/sitemap/<id>.xml` that hold URLs:

| Child | What | lastmod |
|---|---|---|
| `static` | home, `/snaps`, `/videos`, `/videos/shorts`, `/communities`, `/privacy`, `/terms`, each with its pt-BR / es / x-default alternates | newest public post (home, directory), video post, snap; none for Shorts (3Speak's list); the legal pages' effective date (`LEGAL.effectiveDate`) |
| `communities` | communities with public posts in the mirror (NSFW communities excluded by the rule) | their newest public post |
| `topics` | tags on at least `TOPIC_MIN_POSTS` (5) public posts | their newest post |
| `profiles` | authors of public posts in the mirror | their newest public post |
| `posts-0` … `posts-9` | public posts, newest first, `POSTS_PER_SITEMAP` (10,000) each, at most 100,000 | edit time, else publication |

Everything comes from our mirror, never HafSQL, through the feeds' rules (`IS_PUBLIC_POST`,
`IS_PUBLIC_SNAP`, the videos `scopeFilter`; topics reuse the topic directory's aggregate), so nothing
muted, hidden, greyed, NSFW or deleted is listed. Cached an hour in the DAL
(`src/domain/seo/sitemap.data.ts`); the routes call `connection()`, so the build needs no database.

**Snaps are not listed**: at most 280 characters, often one-liners or bots', and the timeline that
gathers them is listed. Their pages stay indexable when reached by links; revisit with data.

**Queries and indexes** (no new index, no migration): the posts pages walk
`content_kind_created_at_idx` (kind, created_at DESC) with OFFSET ≤ 90,000 and join `community` by its
primary key; counts, communities, profiles and newest dates aggregate the 30-day mirror's posts or snaps
through the same index; topics reuse the topic directory's cached aggregate (one pass over the
mirror's public posts, measured ~65 ms at 11.5k posts).
Not checked with EXPLAIN (no database was available when this was built); check on the server with
`EXPLAIN ANALYZE` if a sitemap is slow.

## 3. robots.txt (when on)

Disallowed, each unprefixed and with every language prefix (`CRAWL_DISALLOWED`, derived from
`src/config/routes.ts`): `/api/`, `/dev/`, `/settings`, `/submit`, `/search`, `/saved`,
`/notifications`, `/wallet`, `/for-you`, `/following`, `/?sort=following`, `/?sort=for-you`.
Pages that public pages link to (login, a profile's wallet and lists) are **not** blocked: they carry
noindex, which a crawler can only read if it may fetch them. Sort and filter variants are not blocked
either: their canonical names the base page (§5). Cloudflare prepends its "content signals" comment
block in production; our rules follow it and stay valid.

### Slowed crawlers

After indexing went on, crawlers made about 10 requests a second, ClaudeBot alone 56% of them (owner
decision 2026-12-29: slow, never block). Heavy AI-training and bulk SEO crawlers get `Crawl-delay: 5`:
ClaudeBot, anthropic-ai, GPTBot, Amazonbot, Bytespider, CCBot, meta-externalagent, AhrefsBot,
SemrushBot, MJ12bot, DotBot, PetalBot, RiverBot. A crawler obeys only the most specific group that
names it, so each of these has its own group that repeats the `*` group's Allow / Disallow (built
from the same `CRAWL_DISALLOWED`) plus the delay. `*` has no delay: Googlebot (which ignores
Crawl-delay anyway), Bingbot and the assistants' live fetchers (OAI-SearchBot, ChatGPT-User,
Claude-SearchBot, Claude-User, PerplexityBot, ExaSearchBot) are untouched. To change who is slowed or
the delay: `SLOWED_CRAWLERS` / `CRAWL_DELAY_SECONDS` in `src/domain/seo/indexing.ts`, one line each.
Crawl-delay is advisory; a bot that ignores it would need a rate limit at Cloudflare instead.

## 4. Languages

The proxy serves an unprefixed URL in the reader's language (cookie, else Accept-Language, else
English; docs/I18N.md §2). Crawlers send neither, so they see English there. `/pt-BR/…` and `/es/…`
always render in that language and are never redirected (checked on a production build: `<html lang>`,
title and canonical in each).

One builder, `alternatesFor` (`src/domain/seo/alternates.ts`), used by pages through `seoAlternates`
(`src/components/seo/seo-metadata.ts`) and by the static sitemap:

- **Landing pages** (`localised`: home, Snaps, Videos, Shorts, the communities directory, the privacy notice and the terms): our own
  translated words. Canonical = the page's own language form (unprefixed for English, `/pt-BR/snaps`
  for Portuguese, never pointing across languages). Alternates: `en` and `x-default` = unprefixed,
  `pt-BR` and `es` = prefixed. `/en/…` is never advertised.
- **User-content pages** (`content`: posts, snaps, profiles, communities, topics): what users wrote
  is not translated, only the buttons around it, so language versions would look like duplicates.
  One canonical, the unprefixed URL, from every language form; no hreflang. The conservative choice;
  revisit only if language-specific landing traffic justifies it.

A reader whose browser is Portuguese and who opens an unprefixed landing page gets Portuguese with
the canonical `/pt-BR/…`: true for what they see. Crawlers never hit that case.

## 5. Titles, descriptions, canonical policy, noindex

Every indexable route has its own title and description in all three languages (home: the site title;
Snaps, Videos, Shorts, Communities, Privacy notice, Terms of use: their headings and descriptions; topics, communities, profiles,
posts: their names, with a fallback description when the community has no about line or the post or
snap has no text).

**Query variants**: every canonical drops the query (`canonicalPathOf`): `?sort=`, `?source=`, `?app=`,
`?community=`, `?joined=`, `?view=blog`, `?q=`, `?page=`. A parameter that one day makes a page of its
own goes in `OWN_PAGE_PARAMS`. A reply's permalink stays canonical to itself (it shows the thread from
that reply) and gets no structured data. A cross-post's URL (`/@x/original-permlink-hive-NNN`) renders its
original's page, so its canonical is the original's URL (the page's `post.url`, through `seoAlternates`), and
cross-posts are never in the sitemap (`NOT_CROSS_POST` in `sitemap.data.ts`).

**Always noindex** (metadata, whatever the switch): settings, saved, notifications, search, login, the
composer, `/wallet`, `/dev/*`, not-found pages, posts and snaps the public rules hide (muted, grey,
NSFW: `visibility.hidden`), and profile sections other than Posts and Snaps (Comments, Likes,
Communities, Governance, Followers, Following, Wallet: `isIndexedProfileSection`).

### Who gets what (posts, snaps and profiles the server does not read for anonymous readers)

While `BROWSER_CHAIN_READS` is on (docs/HAFSQL_NOTES.md §20): a verified search engine (reverse and forward
DNS, `src/domain/seo/crawlers.ts`) and a signed-in reader get the server page as before; an anonymous page
load of a post or snap the mirror does not hold gets a light shell (200, `X-Robots-Tag: noindex`, the post's
canonical URL in a `Link: <…>; rel="canonical"` header, not shared-cached) that the reader's browser fills.
A profile whose author has nothing in the mirror gets the account shell the same way (`/@name` canonical);
a profile the mirror knows is its server page with the header filled by the browser (the page's title is the
account name alone for anonymous readers). So what a search engine indexes is always the server page; a crawler that fails the DNS check (or claims a
user agent it is not) sees only the shell and indexes nothing. Posts in the mirror are server pages for everyone (for anonymous readers their comments and Author box are
read by the browser; the post itself, title, description and structured data are in the HTML).

## 6. Structured data

Builders in `src/domain/seo/json-ld.ts`, rendered only by `JsonLd` (`src/components/seo/json-ld.tsx`),
escaped by `serializeJsonLd` (`<`, `>`, `&`, U+2028/2029 as unicode escapes: hostile user text cannot
close the script). Data comes from the DTOs the page already has; no extra reads.

- Home: `WebSite` with a `SearchAction` on `/search?q=` (Google no longer shows the sitelinks search
  box, but the markup still names the site).
- Post: `DiscussionForumPosting` (the SocialMediaPosting subtype for a thread people reply to, which
  Google documents for forum and community content; Article would claim editorial content) with
  author, dates, headline, image, keywords, comment and like counts. The payout is never presented as
  a rating or price. `VideoObject` inside it only when the lead video has a still and a player URL.
  `BreadcrumbList` (site → community → post) when the post is in a community.
- Profile: `ProfilePage` about a `Person` (name, @name, avatar, about, website as `sameAs`, follower
  counts), from the profile header's read, on every profile section.

## 7. Links in user content

Links in posts, snaps, comments and profile websites keep `rel="nofollow noopener noreferrer ugc"`
(owner decision 2026-12-25). The value is one constant, `EXTERNAL_REL` in
`src/domain/content/embed.ts`, used by the content renderer and the video players (the profile header
still writes the same words by hand: `src/components/user/profile-header.tsx`). Followed links for
trusted authors is an open idea: anyone can post on Hive and followed links attract link spam, so it
would need a rule (reputation, not moderated, not automated) passed from the mappers into the renderer.

## 8. Launch checklist

1. Publish the privacy notice and the terms (reading history, Google sign-in, account creation).
   **Built** (`/privacy`, `/terms`, `feature/legal-pages`, 2026-12-25), **pending the owner's review** of the text and
   its open points (governing law, minimum age, contact route); set `LEGAL.effectiveDate` (`src/config/legal.ts`)
   to the publication day.
2. Set `SEARCH_INDEXING_ENABLED=true` in the server environment and restart the web app.
3. Remove Caddy's `X-Robots-Tag` header (docs/SERVER.local.md), validate, reload.
4. Check: `curl -sI https://hivebr.app/` has no `x-robots-tag`; `/robots.txt` lists the sitemap;
   `/sitemap.xml` and a child load; a hidden post and `/search` still say noindex.
5. Search Console: verify the domain, submit `https://hivebr.app/sitemap.xml`, inspect a post, a
   profile, a community and `/pt-BR/snaps`.
6. Watch for the first weeks: Pages report (indexed vs "crawled, not indexed", "duplicate without
   user-selected canonical"), sitemap read errors, Core Web Vitals, crawl stats against server load,
   and the Rich results reports (Discussion forum, Profile page, Breadcrumbs, Videos).

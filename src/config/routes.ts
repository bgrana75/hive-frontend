/**
 * The one home for the site's URLs. No component or mapper builds a path by hand: they call these
 * builders, so moving a page is a one-file edit. Pure; safe on the server and in the browser.
 *
 * Posts and profiles use Hive's own URL shape (`/@author/permlink`, `/@account`), so links copied
 * from other Hive front-ends keep working. Next.js treats a folder named `@x` as a parallel-route
 * slot, so `next.config.ts` rewrites these public paths to `/post/…` and `/user/…`
 * (`HIVE_PATH_REWRITES` below is the single list it uses).
 */

// Relative, not "@/…": next.config.ts imports this file before path aliases exist.
import { isAccountName, isCommunityName, isPermlink } from "../domain/content/hive-identifiers";
import { NEW_USERS_WINDOWS, type NewUsersWindow } from "../domain/feed/new-users";
import { isPostSort, POST_SORTS, VIDEO_SOURCES, type FeedTab, type PostScope, type PostSort, type VideoSource } from "../domain/post/post";
import { PROFILE_SEGMENTS, type ProfileList, type ProfilePostView, type ProfileTab } from "../domain/user/profile-tabs";
import { DEFAULT_LOCALE, LOCALES, withoutLocale, type Locale } from "../i18n/locales";

import { SITE } from "./site";

const segment = (value: string) => encodeURIComponent(value);

/** A feed path on a tab: the default sort has the bare path. */
const sorted = (path: string, tab: FeedTab = POST_SORTS[0]) => (tab === POST_SORTS[0] ? path : `${path}?sort=${tab}`);

export const routes = {
  home: () => "/",
  /** The Posts home feed on a tab (Hot, New, Following, For you). The default sort has the bare URL. */
  postsFeed: (tab?: FeedTab) => sorted("/", tab),
  /** The home feed's New users tab for an account-age window (`?joined=3m`); the default window has no parameter. */
  newUsersFeed: (window: NewUsersWindow = NEW_USERS_WINDOWS[0]) =>
    window === NEW_USERS_WINDOWS[0] ? sorted("/", "new-users") : `${sorted("/", "new-users")}&joined=${window}`,
  /**
   * Any posts feed (home, a community, a topic) on one of its tabs: what the tabs link to. A tab the
   * scope does not offer (Following outside home) gives the scope's default.
   */
  scopedFeed: (scope: PostScope, tab?: FeedTab): string => {
    if (scope.kind === "all") return routes.postsFeed(tab);
    if (scope.kind === "author") return routes.user(scope.name);
    const sort = isPostSort(tab) ? tab : undefined;
    if (scope.kind === "videos") return routes.videos({ sort, source: scope.source });
    return scope.kind === "community" ? routes.community(scope.name, sort) : routes.topic(scope.tag, sort);
  },
  /** The Snaps timeline, narrowed to one app (container slug) and/or one community (`snapTimelineUrl` builds these). */
  snaps: ({ app, community }: { app?: string; community?: string } = {}) => {
    const params = new URLSearchParams();
    if (app) params.set("app", app);
    if (community) params.set("community", community);
    const search = params.toString();
    return search ? `/snaps?${search}` : "/snaps";
  },
  /**
   * The Videos section's Videos view: posts that lead with a video, Hot (bare) or New (`?sort=new`),
   * every source (bare) or 3Speak's only (`?source=3speak`).
   */
  videos: ({ sort, source }: { sort?: PostSort; source?: VideoSource } = {}) => {
    const params = new URLSearchParams();
    if (sort && sort !== POST_SORTS[0]) params.set("sort", sort);
    if (source && source !== VIDEO_SOURCES[0]) params.set("source", source);
    const search = params.toString();
    return search ? `/videos?${search}` : "/videos";
  },
  /** The Videos section's Shorts view: 3Speak's vertical videos, one at a time. */
  shorts: () => "/videos/shorts",
  post: (author: string, permlink: string) => `/@${segment(author)}/${segment(permlink)}`,
  /** A snap's own page: Hive's comment URL, as for posts (the page shows the snap view for a snap). */
  snap: (author: string, permlink: string) => `/@${segment(author)}/${segment(permlink)}`,
  user: (account: string) => `/@${segment(account)}`,
  /** A profile tab (`/@alice/snaps`); Posts is the bare profile URL. */
  userTab: (account: string, tab: ProfileTab) => (tab === "posts" ? routes.user(account) : `${routes.user(account)}/${tab}`),
  /** The profile's Posts tab in one of its views: the account's posts (the bare profile URL) or its blog, posts and reblogs (`?view=blog`). */
  userPosts: (account: string, view: ProfilePostView) => (view === "posts" ? routes.user(account) : `${routes.user(account)}?view=blog`),
  /** An account's wallet tab (balances are public; actions only on your own); `history` filters its history. */
  userWallet: (account: string, history?: string) =>
    `${routes.userTab(account, "wallet")}${history ? `?history=${encodeURIComponent(history)}` : ""}`,
  /** Your own wallet (login required): redirects to `userWallet` of the session account. */
  wallet: () => "/wallet",
  /** Who follows the account, or whom it follows (reached from the profile header's counts). */
  userList: (account: string, list: ProfileList) => `${routes.user(account)}/${list}`,
  community: (name: string, sort?: PostSort) => sorted(`/c/${segment(name)}`, sort),
  /** The communities directory; `query` filters by name, `page` counts from 1 (the first has none). */
  communities: ({ query, page }: { query?: string; page?: number } = {}) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (page && page > 1) params.set("page", String(page));
    const search = params.toString();
    return search ? `/communities?${search}` : "/communities";
  },
  topic: (tag: string, sort?: PostSort) => sorted(`/t/${segment(tag)}`, sort),
  /**
   * Search results (`/search?q=…&type=…&sort=…&page=…`). Defaults are left out of the URL: the type
   * "all", the sort "relevant", page 1. Values are the parsed ones from src/domain/search/search.ts.
   */
  search: (query?: string, options: { type?: string; sort?: string; page?: number } = {}) => {
    const params: [string, string][] = [];
    if (query) params.push(["q", query]);
    if (options.type && options.type !== "all") params.push(["type", options.type]);
    if (options.sort && options.sort !== "relevant") params.push(["sort", options.sort]);
    if (options.page && options.page > 1) params.push(["page", String(options.page)]);
    const search = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
    return search ? `/search?${search}` : "/search";
  },
  /** The login page; `next` is where to go afterwards (a local path, checked by `safeNextPath`). */
  login: (next?: string) => (next && safeNextPath(next) !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login"),
  /** The post composer; `community` preselects where to post (`/submit?community=hive-123`). */
  /** The composer for a new post: `community` preselects where, `draft` opens one of the viewer's drafts, `template` starts from one of their templates. */
  createPost: (options: { community?: string; draft?: string; template?: string } = {}) => {
    const query = new URLSearchParams();
    if (options.community) query.set("community", options.community);
    if (options.draft) query.set("draft", options.draft);
    if (options.template) query.set("template", options.template);
    const text = query.toString();
    return text ? `/submit?${text}` : "/submit";
  },
  /** The composer editing one of the viewer's own posts (the author is the session's account). */
  editPost: (permlink: string) => `/submit?edit=${encodeURIComponent(permlink)}`,
  /** The notifications page; `filter` is one of its tabs (NOTIFICATION_FILTERS), "all" has the bare URL. */
  alerts: (filter?: string) => (filter && filter !== "all" ? `/notifications?filter=${encodeURIComponent(filter)}` : "/notifications"),
  /** Governance: the witnesses list (the left navigation's Governance entry). */
  witnesses: () => "/witnesses",
  /** Governance: the DHF proposals; `status` is one of its tabs (PROPOSAL_TABS), Active has the bare URL. */
  proposals: (status?: string) => (status && status !== "active" ? `/proposals?status=${encodeURIComponent(status)}` : "/proposals"),
  forYou: () => "/for-you",
  following: () => "/following",
  /** The logged-in user's saved posts (bookmarks). Private: only their own. */
  saved: () => "/saved",
  /** The posts that were on the logged-in user's screen lately (their own impressions). Private: only their own. */
  recentlySeen: () => "/recently-seen",
  /** The posts the logged-in user marked "Not interested" (to undo one). Private: only their own. */
  notInterested: () => "/not-interested",
  /** The logged-in user's drafts and templates of posts. Private: only their own. */
  drafts: () => "/drafts",
  /** Account settings: the Google link, the app account's authority, how actions are signed. */
  settings: () => "/settings",
  /** Settings at its Privacy card (personalisation and the reading history; `ReadingPrivacySettings`). */
  privacySettings: () => "/settings#settings-privacy",
  /** Editing the logged-in user's own profile (display name, about, pictures …). */
  editProfile: () => "/settings/profile",
  /** A new Hive account for a Google sign-in without one: the name, consent, then the queue (docs/AUTH.md §10). */
  newAccount: () => "/settings/new-account",
  /** Starts Google sign-in (a Route Handler that redirects to Google); `next` as for `login`. */
  googleSignIn: (next?: string) =>
    next && safeNextPath(next) !== "/" ? `/api/auth/google/start?next=${encodeURIComponent(next)}` : "/api/auth/google/start",
  /** The login page saying why a Google sign-in did not complete (`Login.google.errors.<code>`). */
  googleSignInFailed: (code: string) => `/login?google=${encodeURIComponent(code)}`,
  /** Where Google sends the browser back (the OAuth redirect URI, registered with Google). */
  googleCallback: () => "/api/auth/google/callback",
  /** The composer's image upload endpoint (POST, multipart). */
  imageUpload: () => "/api/media/upload",
  /** The privacy notice (src/config/legal.ts, docs/SEO.md §8). Public and indexable. */
  privacy: () => "/privacy",
  /** The terms of use. Public and indexable. */
  terms: () => "/terms",
  /** The sitemap index (a Route Handler, src/app/sitemap.xml) that lists every child sitemap. */
  sitemapIndex: () => "/sitemap.xml",
  /** One child sitemap (src/app/sitemaps/sitemap.ts, `generateSitemaps`), by its id (docs/SEO.md). */
  sitemap: (id: string) => `/${SITEMAPS_SEGMENT}/sitemap/${segment(id)}.xml`,
  /** robots.txt (src/app/robots.ts). */
  robots: () => "/robots.txt",
} as const;

/** Every API route starts here (Route Handlers under src/app/api): never a page. */
export const API_PREFIX = "/api/";
/** The developer pages (`/dev/ui` …): never for readers or crawlers. */
export const DEV_PREFIX = "/dev/";
/** First path segment of the child sitemaps (`/sitemaps/sitemap/<id>.xml`), outside the locale segment. */
export const SITEMAPS_SEGMENT = "sitemaps";

/**
 * A page path in a given language's URL form (docs/I18N.md §2, docs/SEO.md): English is the
 * unprefixed path, every other language carries its prefix (`/snaps` → `/pt-BR/snaps`, `/` →
 * `/es`). A query stays after the path. The one place a language prefix is put on a path.
 */
export function localisedPath(path: string, locale: Locale): string {
  return locale === DEFAULT_LOCALE ? path : prefixedPath(path, locale);
}

/** A page path with the language prefix, English too (`/snaps` → `/en/snaps`): the explicit forms robots.txt must cover. */
export function prefixedPath(path: string, locale: Locale): string {
  const [pathname, query] = splitQuery(path);
  return `/${locale}${pathname === "/" ? "" : pathname}${query}`;
}

/** The path and its query (with the "?"), apart. */
const splitQuery = (path: string): [string, string] => {
  const at = path.indexOf("?");
  return at === -1 ? [path, ""] : [path.slice(0, at), path.slice(at)];
};

/** A site path as an absolute URL on the public origin (`SITE.url`): canonical links, sitemaps, structured data. */
export const absoluteUrl = (path: string): string => new URL(path, SITE.url).href;

/** Pages that need login. proxy.ts redirects to the login page optimistically; each page checks again. */
export const LOGIN_REQUIRED_PATHS: readonly string[] = [routes.createPost(), routes.alerts(), routes.settings(), routes.editProfile(), routes.newAccount(), routes.saved(), routes.recentlySeen(), routes.notInterested(), routes.drafts(), routes.wallet()];

/**
 * Where to send the user after login: `next` when it is a path on this site, else the home page.
 * Refuses absolute and protocol-relative URLs ("//evil.example"), backslash tricks and the login
 * page itself, so a login link cannot redirect anywhere else (open redirect).
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const url = new URL(next, "https://local.invalid");
    if (url.origin !== "https://local.invalid" || url.pathname === "/login") return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

/** Public Hive-style paths → the route folders that serve them, under the locale segment (`/<locale>/…`). */
export const HIVE_PATH_REWRITES = [
  // Profile sections first: `/@alice/snaps` is the profile's Snaps tab, never a post (Hive front-ends agree).
  { source: `/@:account/:section(${PROFILE_SEGMENTS.join("|")})`, destination: "/user/:account/:section" },
  { source: "/@:author/:permlink", destination: "/post/:author/:permlink" },
  { source: "/@:account", destination: "/user/:account" },
] as const;

/** A HIVE_PATH_REWRITES entry as a matcher: `:name` takes one segment, `:name(a|b)` one of those words. */
const HIVE_PATH_MATCHERS = HIVE_PATH_REWRITES.map(({ source, destination }) => ({
  pattern: new RegExp(`^${source.replace(/:(\w+)(?:\(([^)]*)\))?/g, (_, name: string, words?: string) => `(?<${name}>${words ?? "[^/]+"})`)}$`),
  destination,
}));

/**
 * The route path that serves a public path, under the locale segment: what PATH_REWRITES does,
 * in one step (`/` → `/en`, `/@alice/a-post` → `/pt-BR/post/alice/a-post`, `/pt-BR/@alice` →
 * `/pt-BR/user/alice`). The proxy rewrites every page here itself, keeping the query, because a
 * next.config.ts rewrite tells the client router the page was rendered without the URL's query
 * (its `x-nextjs-rewritten-query` header is empty), so the router would reuse `/`'s page for
 * `/?sort=following` (docs/I18N.md §2).
 */
export function routePathOf(pathname: string, locale: Locale): string {
  const path = withoutLocale(pathname);
  for (const { pattern, destination } of HIVE_PATH_MATCHERS) {
    const groups = pattern.exec(path)?.groups;
    if (groups) return `/${locale}${destination.replace(/:(\w+)/g, (_, name: string) => groups[name] ?? "")}`;
  }
  return path === "/" ? `/${locale}` : `/${locale}${path}`;
}

/**
 * First path segments outside the `[locale]` segment that are dynamic routes, so the English rewrite
 * below must leave them alone (dynamic routes match after the rewrites): API routes, Next.js files,
 * the manifest icons (`src/app/app-icon/[variant]`, docs/PWA.md) and the child sitemaps (docs/SEO.md).
 */
const LOCALE_FREE_SEGMENTS = [API_PREFIX.slice(1, -1), "_next", "app-icon", SITEMAPS_SEGMENT];

/** The first path segment a locale route takes: `:locale(<every LOCALES entry, joined by |>)`. */
const LOCALE_PARAM = `:locale(${LOCALES.join("|")})`;

/**
 * Every rewrite next.config.ts applies (afterFiles: after the API routes and files, before the
 * dynamic `[locale]` route), in order. Every page lives under `src/app/[locale]` (docs/I18N.md §2):
 *
 * 1. The Hive-style paths of a locale path (`/pt-BR/@alice` → `/pt-BR/user/alice`): what the proxy
 *    produces for a reader of another language, and explicit locale URLs.
 * 2. The same paths and every other path that names no locale → English (`/@alice` →
 *    `/en/user/alice`, `/snaps` → `/en/snaps`). English never depends on the proxy's rewrite, so it
 *    works even where proxy rewrites cannot stay internal (`rewritesStayInternal`).
 */
export const PATH_REWRITES = [
  ...HIVE_PATH_REWRITES.map(({ source, destination }) => ({ source: `/${LOCALE_PARAM}${source}`, destination: `/:locale${destination}` })),
  ...HIVE_PATH_REWRITES.map(({ source, destination }) => ({ source, destination: `/${DEFAULT_LOCALE}${destination}` })),
  { source: "/", destination: `/${DEFAULT_LOCALE}` },
  { source: `/:path((?!(?:${[...LOCALES, ...LOCALE_FREE_SEGMENTS].join("|")})(?:/|$)).*)`, destination: `/${DEFAULT_LOCALE}/:path` },
];

/**
 * Other Hive front-ends. A link to one of them in Hive content is rewritten to our own page for the
 * same post, profile, community or topic (`localPathOfHiveUrl`), so readers stay here. Hosts are
 * compared without a leading "www.". Wallet-only hosts (wallet.hive.blog …) are left out.
 */
export const HIVE_FRONTEND_HOSTS: readonly string[] = [
  "peakd.com",
  "beta.peakd.com",
  "hive.blog",
  "hiveblog.io",
  "ecency.com",
  "inleo.io",
  "leofinance.io",
  "liketu.com",
];

const OWN_HOST = new URL(SITE.url).hostname;

/**
 * Whether an absolute URL is on one of the Hive front-ends above, or on this site itself (a body
 * written here links to our own pages by their full URL), a leading "www." ignored.
 */
export const isHiveFrontendUrl = (url: URL): boolean => {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return host === OWN_HOST || HIVE_FRONTEND_HOSTS.includes(host);
};

/** Second path segments that are profile tabs on Hive front-ends, not permlinks (`/@alice/posts`). */
const HIVE_PROFILE_TABS = new Set([
  "blog",
  "posts",
  "comments",
  "replies",
  "feed",
  "wallet",
  "notifications",
  "followers",
  "following",
  "payout",
  "communities",
  "activities",
  "settings",
  "permissions",
  "rewards",
  "trail",
  "snaps",
  "likes",
  "threads",
  "waves",
]);

/** Hive front-ends' profile tabs that we have too, by their segment there. */
const HIVE_TAB_EQUIVALENTS: Readonly<Record<string, ProfileTab | ProfileList>> = {
  snaps: "snaps",
  threads: "snaps",
  waves: "snaps",
  comments: "comments",
  likes: "likes",
  communities: "communities",
  wallet: "wallet",
  followers: "followers",
  following: "following",
};

/** Our page for a profile tab of another Hive front-end: the same tab when we have it, else the profile. */
function profilePath(account: string, tab: string | undefined): string {
  // Hive's blog (posts and reblogs) is our Posts tab's Blog view.
  if (tab === "blog") return routes.userPosts(account, "blog");
  const ours = tab === undefined ? undefined : HIVE_TAB_EQUIVALENTS[tab];
  if (ours === "followers" || ours === "following") return routes.userList(account, ours);
  return ours ? routes.userTab(account, ours) : routes.user(account);
}

/** First path segments that list a tag or community on Hive front-ends (`/trending/photography`). */
const LISTING_PREFIXES = new Set(["trending", "created", "hot", "new", "promoted", "payout", "muted", "c", "f"]);

/** A URL path segment decoded (dynamic route params arrive still percent-encoded); as given when malformed. */
export const decodeSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** Our page for a tag or community listing. */
const listingPath = (tag: string) => {
  const name = tag.toLowerCase();
  return isCommunityName(name) ? routes.community(name) : routes.topic(name);
};

/**
 * Our path for a Hive front-end URL (a host in HIVE_FRONTEND_HOSTS, or a path relative to one),
 * or null when it is not a post, profile, community or topic we can show:
 * - `/@author/permlink`, `/<category>/@author/permlink` → the post
 * - a `#@author/permlink` fragment (a comment anchor on hive.blog) → that comment's own page
 * - `/@account`, `/@account/<profile tab>` → the profile
 * - `/trending/<tag>`, `/created/<tag>`, `/c/hive-NNN` … → the topic or community
 * - `/hive-NNN`, a bare community name → the community
 */
export function localPathOfHiveUrl(pathname: string, hash = ""): string | null {
  const anchor = /^#@([^/]+)\/([^/?#]+)$/.exec(hash);
  if (anchor) {
    const [author, permlink] = [decodeSegment(anchor[1]).toLowerCase(), decodeSegment(anchor[2])];
    if (isAccountName(author) && isPermlink(permlink)) return routes.post(author, permlink);
  }
  const segments = pathname.split("/").filter(Boolean).map(decodeSegment);
  const accountAt = segments.findIndex((segment) => segment.startsWith("@"));
  if (accountAt !== -1 && accountAt <= 1) {
    const account = segments[accountAt].slice(1).toLowerCase();
    if (!isAccountName(account)) return null;
    const next = segments[accountAt + 1];
    if (next === undefined || (accountAt === 0 && HIVE_PROFILE_TABS.has(next))) return profilePath(account, next);
    return isPermlink(next) && segments.length === accountAt + 2 ? routes.post(account, next) : null;
  }
  if (segments.length === 1 && isCommunityName(segments[0])) return routes.community(segments[0]);
  if (segments.length >= 2 && LISTING_PREFIXES.has(segments[0].toLowerCase())) {
    const tag = segments[1];
    return /^[\p{L}\p{N}-]{1,24}$/u.test(tag) ? listingPath(tag) : null;
  }
  return null;
}

/**
 * Our path for an absolute URL on a Hive front-end or on this site (`isHiveFrontendUrl`), or null
 * when it is elsewhere or not a page we show: the search box's direct jumps, a witness's
 * announcement link.
 */
export const localPathOfUrl = (url: URL): string | null => (isHiveFrontendUrl(url) ? localPathOfHiveUrl(url.pathname, url.hash) : null);

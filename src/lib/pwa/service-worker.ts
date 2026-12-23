/**
 * The service worker (docs/PWA.md §3), hand-written, no library. Its only jobs: make the app
 * installable, show a small offline page in the reader's language when a page load fails with no
 * network, and serve the build's static files (content-hashed scripts, styles, fonts) and the app
 * icons cache-first, from a cache named after the build that the next build's worker deletes.
 *
 * It never caches or answers pages (HTML), RSC payloads, Server Action POSTs, `/api/*` (the viewer
 * batch, likes, notifications, sign-in) or anything else that differs per user, and it never
 * touches a request to another origin (the image proxy, video hosts, 3Speak frames, wallets).
 *
 * The rules are pure functions, unit-tested here (`service-worker.test.ts`) and copied into the
 * worker's source with `Function.prototype.toString`, so the tested code IS the worker's code. That
 * is why each one is self-contained: no imports, no outer variables, plain syntax.
 *
 * Served by `src/app/sw.js/route.ts` (never cached by browsers or the CDN, `Cache-Control: no-cache`)
 * and registered by `ServiceWorkerRegistrar` (src/components/pwa).
 */

import { appIconUrl } from "@/components/brand/app-icons";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/locales";

/** What a worker needs to know, frozen into its source when `/sw.js` is served. */
export interface WorkerConfig {
  /** The build id: it names the cache, and a new build changes the worker's bytes, so browsers install it. */
  version: string;
  /** Every cache this worker owns starts with it; others on the origin are left alone. */
  cachePrefix: string;
  /** Paths under these prefixes are build files or icons: cache-first. */
  staticPrefixes: readonly string[];
  /** Exact paths that are icons (their URLs carry a content hash in the query): cache-first. */
  staticPaths: readonly string[];
  /** Paths under these prefixes are never touched, not even page loads (sign-in redirects live there). */
  neverPrefixes: readonly string[];
  locales: readonly string[];
  defaultLocale: string;
  /** The offline page of each locale. */
  offlinePaths: Readonly<Record<string, string>>;
  /** Fetched into the build's cache when the worker installs: the offline pages and the main icon. */
  precache: readonly string[];
}

/** The URL the worker is served at and registered with; scope `/`. */
export const SERVICE_WORKER_URL = "/sw.js";
export const CACHE_PREFIX = "hivebr-";

/** The offline page of a locale (`src/app/[locale]/offline/route.ts`). */
export const offlinePath = (locale: Locale) => `/${locale}/offline`;

/** The worker's configuration for a build. */
export function workerConfig(version: string): WorkerConfig {
  return {
    version,
    cachePrefix: CACHE_PREFIX,
    // Content-hashed build files (scripts, styles, fonts) and the manifest icons.
    staticPrefixes: ["/_next/static/", "/app-icon/"],
    // The favicon and the Apple touch icon (`/icon?<hash>`, `/apple-icon?<hash>`).
    staticPaths: ["/icon", "/apple-icon"],
    // Every API route, including the Google sign-in redirects, which are page loads.
    neverPrefixes: ["/api/"],
    locales: LOCALES,
    defaultLocale: DEFAULT_LOCALE,
    offlinePaths: Object.fromEntries(LOCALES.map((locale) => [locale, offlinePath(locale)])),
    precache: [...LOCALES.map(offlinePath), appIconUrl("192")],
  };
}

/** The message a page sends its worker: the language it was rendered in, for the offline page. */
export interface LocaleMessage {
  type: "locale";
  locale: string;
}

/** The request facts the routing rule looks at (the worker builds this from a FetchEvent's request). */
export interface RequestFacts {
  method: string;
  url: string;
  mode: string;
  /** The request carries Next.js's `RSC` header: a router fetch of a page's payload. */
  rsc: boolean;
}

/** What the worker does with a request: answer from the static cache, guard a page load, or stay out of it. */
export type WorkerRoute = "static" | "navigate" | "pass";

/**
 * The one routing rule. Anything not positively a same-origin GET of a build file or icon, or a
 * same-origin page load, is "pass": the worker does not call respondWith and the browser behaves as
 * if there were no worker.
 */
export function workerRouteOf(request: RequestFacts, origin: string, config: WorkerConfig): WorkerRoute {
  if (request.method !== "GET") return "pass";
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return "pass";
  }
  if (url.origin !== origin) return "pass";
  const path = url.pathname;
  for (const prefix of config.neverPrefixes) if (path.indexOf(prefix) === 0) return "pass";
  if (request.mode === "navigate") return "navigate";
  if (request.rsc || url.searchParams.has("_rsc")) return "pass";
  for (const prefix of config.staticPrefixes) if (path.indexOf(prefix) === 0) return "static";
  if (config.staticPaths.indexOf(path) !== -1) return "static";
  return "pass";
}

/** Whether a response may go into the static cache: a complete, same-origin success. */
export function isCacheableResponse(response: { ok: boolean; status: number; type: string }): boolean {
  return response.ok && response.status === 200 && response.type === "basic";
}

/** The caches to delete when a worker activates: ours from other builds. `keep` are this build's. */
export function staleCaches(names: readonly string[], prefix: string, keep: readonly string[]): string[] {
  return names.filter((name) => name.indexOf(prefix) === 0 && keep.indexOf(name) === -1);
}

/**
 * The language of the offline page for a failed page load: the URL's own (`/pt-BR/…`), else the
 * language the reader's last page was rendered in (sent by the page, `LocaleMessage`), else the
 * default. The worker cannot read the language cookie (no cookie access in Safari's workers); the
 * page's `<html lang>` is the proxy's own choice, so this needs no negotiation of its own.
 */
export function offlineLocaleOf(pathname: string, stored: string | null, config: WorkerConfig): string {
  const first = pathname.split("/")[1] ?? "";
  if (config.locales.indexOf(first) !== -1) return first;
  if (stored !== null && config.locales.indexOf(stored) !== -1) return stored;
  return config.defaultLocale;
}

/** The cache names a worker of `config.version` uses. */
export function workerCaches(config: WorkerConfig): { assets: string; meta: string } {
  return { assets: config.cachePrefix + "assets-" + config.version, meta: config.cachePrefix + "meta" };
}

/** The rules the worker's source carries, by the names `workerMain` calls them. */
const WORKER_RULES = { workerRouteOf, isCacheableResponse, staleCaches, offlineLocaleOf, workerCaches };
type WorkerRules = typeof WORKER_RULES;

/* The worker's own scope, typed loosely: these functions run only as the worker's source text. */
interface WorkerScope {
  addEventListener(type: string, listener: (event: WorkerEvent) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  registration: { unregister(): Promise<boolean> };
  /** This worker; "redundant" once a newer one (or the recall worker) has replaced it. */
  serviceWorker?: { state: string };
  location: { origin: string };
}
interface WorkerEvent {
  request: Request;
  data?: unknown;
  waitUntil(promise: Promise<unknown>): void;
  respondWith(response: Promise<Response>): void;
}

/**
 * The worker itself. On install it precaches the offline pages and takes over at once
 * (`skipWaiting`); on activate it deletes every other build's cache and controls open pages
 * (`clients.claim`). Both are safe because it never serves a page or a payload: a page from the
 * previous build keeps working against the network, and only hashed build files (whose URLs differ
 * per build) come from the cache.
 */
function workerMain(scope: WorkerScope, config: WorkerConfig, rules: WorkerRules) {
  const names = rules.workerCaches(config);
  const LOCALE_KEY = "/__sw/locale";
  let storedLocale: string | null = null;

  function readLocale(): Promise<string | null> {
    if (storedLocale !== null) return Promise.resolve(storedLocale);
    return caches
      .open(names.meta)
      .then((cache) => cache.match(LOCALE_KEY))
      .then((response) => (response ? response.text() : null))
      .catch(() => null);
  }

  function offlineResponse(pathname: string): Promise<Response> {
    return readLocale().then((stored) => {
      const locale = rules.offlineLocaleOf(pathname, stored, config);
      return caches
        .open(names.assets)
        .then((cache) => cache.match(config.offlinePaths[locale] ?? ""))
        .then((response) => response || new Response("", { status: 503, statusText: "Offline" }));
    });
  }

  scope.addEventListener("install", (event) => {
    event.waitUntil(
      caches
        .open(names.assets)
        .then((cache) => cache.addAll(config.precache.map((path) => new Request(path, { cache: "reload" }))))
        .then(() => scope.skipWaiting()),
    );
  });

  scope.addEventListener("activate", (event) => {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(rules.staleCaches(keys, config.cachePrefix, [names.assets, names.meta]).map((key) => caches.delete(key))))
        .then(() => scope.clients.claim()),
    );
  });

  scope.addEventListener("message", (event) => {
    const data = event.data as { type?: unknown; locale?: unknown } | null;
    if (!data || data.type !== "locale" || typeof data.locale !== "string" || config.locales.indexOf(data.locale) === -1) return;
    storedLocale = data.locale;
    event.waitUntil(caches.open(names.meta).then((cache) => cache.put(LOCALE_KEY, new Response(data.locale as string))));
  });

  scope.addEventListener("fetch", (event) => {
    const request = event.request;
    const route = rules.workerRouteOf(
      { method: request.method, url: request.url, mode: request.mode, rsc: request.headers.has("RSC") },
      scope.location.origin,
      config,
    );
    if (route === "navigate") {
      event.respondWith(fetch(request).catch(() => offlineResponse(new URL(request.url).pathname)));
    } else if (route === "static") {
      event.respondWith(
        caches.open(names.assets).then((cache) =>
          cache.match(request).then(
            (hit) =>
              hit ||
              fetch(request).then((response) => {
                // A replaced worker finishing a request must not refill a cache its successor deleted.
                const replaced = scope.serviceWorker !== undefined && scope.serviceWorker.state === "redundant";
                if (!replaced && rules.isCacheableResponse(response)) cache.put(request, response.clone()).catch(() => undefined);
                return response;
              }),
          ),
        ),
      );
    }
  });
}

/**
 * The recall worker, served while the kill switch is off: it replaces whatever worker a device has,
 * deletes every cache of ours and unregisters itself. It has no fetch handler, so from the moment it
 * installs nothing is intercepted.
 */
function recallMain(scope: WorkerScope, config: WorkerConfig) {
  function clear() {
    return caches.keys().then((keys) => Promise.all(keys.filter((key) => key.indexOf(config.cachePrefix) === 0).map((key) => caches.delete(key))));
  }
  scope.addEventListener("install", () => {
    void scope.skipWaiting();
  });
  // Cleared again after unregistering: a request the replaced worker was still finishing may have written.
  scope.addEventListener("activate", (event) => {
    event.waitUntil(
      clear()
        .then(() => scope.registration.unregister())
        .then(clear),
    );
  });
}

/** The worker's source text: the live worker, or the recall worker when the kill switch is off. */
export function serviceWorkerSource(config: WorkerConfig, enabled: boolean): string {
  const header = `/* ${config.cachePrefix}sw ${JSON.stringify(config.version)} ${enabled ? "live" : "recall"} */\n`;
  if (!enabled) return `${header}(${recallMain.toString()})(self, ${JSON.stringify(config)});\n`;
  // Keys are written out: a production build renames functions, so `rule.name` cannot be trusted.
  const rules = Object.entries(WORKER_RULES)
    .map(([key, rule]) => `${JSON.stringify(key)}: ${rule.toString()}`)
    .join(",\n");
  return `${header}(${workerMain.toString()})(self, ${JSON.stringify(config)}, {\n${rules}\n});\n`;
}

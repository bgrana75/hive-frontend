import { describe, expect, it, vi } from "vitest";

import { LOCALES } from "@/i18n/locales";

import {
  CACHE_PREFIX,
  isCacheableResponse,
  offlineLocaleOf,
  serviceWorkerSource,
  staleCaches,
  workerCaches,
  workerConfig,
  workerRouteOf,
  type RequestFacts,
} from "./service-worker";

const ORIGIN = "https://hivebr.app";
const config = workerConfig("build-1");
const get = (path: string, extra: Partial<RequestFacts> = {}): RequestFacts => ({
  method: "GET",
  url: path.startsWith("http") ? path : `${ORIGIN}${path}`,
  mode: "cors",
  rsc: false,
  ...extra,
});
const route = (facts: RequestFacts) => workerRouteOf(facts, ORIGIN, config);

describe("the worker's routing rule", () => {
  it("serves build files and icons cache-first", () => {
    for (const path of ["/_next/static/chunks/app-1a2b.js", "/_next/static/css/x.css", "/_next/static/media/inter.woff2", "/app-icon/192", "/icon?abc123", "/apple-icon?def"]) {
      expect(route(get(path)), path).toBe("static");
    }
  });

  it("guards page loads (network only, offline page on failure) but never caches them", () => {
    expect(route(get("/", { mode: "navigate" }))).toBe("navigate");
    expect(route(get("/@alice/a-post", { mode: "navigate" }))).toBe("navigate");
  });

  it("never touches per-user, API, payload or action requests", () => {
    const untouched: RequestFacts[] = [
      get("/api/viewer/state"),
      get("/api/viewer/communities"),
      get("/api/likes/state?ids=1"),
      get("/api/auth/google/callback?code=x", { mode: "navigate" }),
      get("/api/auth/google/start", { mode: "navigate" }),
      get("/snaps", { rsc: true }),
      get("/snaps?_rsc=abc"),
      get("/notifications"),
      { method: "POST", url: `${ORIGIN}/snaps`, mode: "cors", rsc: false },
      { method: "POST", url: `${ORIGIN}/_next/static/chunks/a.js`, mode: "cors", rsc: false },
      get("/pt-BR/manifest.webmanifest"),
      get("/sw.js"),
    ];
    for (const facts of untouched) expect(route(facts), `${facts.method} ${facts.url}`).toBe("pass");
  });

  it("never touches another origin: image proxy, video hosts, 3Speak frames, wallets", () => {
    for (const url of [
      "https://images.hive.blog/0x0/https://x/y.jpg",
      "https://3speak.tv/embed?v=a/b",
      "https://ipfs.skatehive.app/ipfs/Qm",
      "https://api.hive.blog/",
      "https://hivebr.app.evil.example/_next/static/a.js",
      "http://hivebr.app/_next/static/a.js",
    ]) {
      expect(route(get(url)), url).toBe("pass");
      expect(route(get(url, { mode: "navigate" })), url).toBe("pass");
    }
    expect(route(get("not a url"))).toBe("pass");
  });

  it("caches only complete same-origin successes", () => {
    expect(isCacheableResponse({ ok: true, status: 200, type: "basic" })).toBe(true);
    expect(isCacheableResponse({ ok: true, status: 206, type: "basic" })).toBe(false);
    expect(isCacheableResponse({ ok: false, status: 404, type: "basic" })).toBe(false);
    expect(isCacheableResponse({ ok: false, status: 0, type: "opaque" })).toBe(false);
  });
});

describe("caches and versions", () => {
  it("names the build's cache after the build id, and deletes every other build's on activate", () => {
    const names = workerCaches(config);
    expect(names.assets).toBe(`${CACHE_PREFIX}assets-build-1`);
    const all = [`${CACHE_PREFIX}assets-build-0`, names.assets, names.meta, "someone-elses-cache", `${CACHE_PREFIX}assets-old`];
    expect(staleCaches(all, CACHE_PREFIX, [names.assets, names.meta])).toEqual([`${CACHE_PREFIX}assets-build-0`, `${CACHE_PREFIX}assets-old`]);
  });

  it("precaches the offline page of every language and the main icon, nothing per user", () => {
    expect(config.precache).toEqual([...LOCALES.map((locale) => `/${locale}/offline`), "/app-icon/192"]);
  });
});

describe("the offline page's language", () => {
  it("is the URL's, else the last page's, else English", () => {
    expect(offlineLocaleOf("/pt-BR/snaps", "en", config)).toBe("pt-BR");
    expect(offlineLocaleOf("/snaps", "pt-BR", config)).toBe("pt-BR");
    expect(offlineLocaleOf("/snaps", null, config)).toBe("en");
    expect(offlineLocaleOf("/snaps", "fr", config)).toBe("en");
  });
});

/** A fake worker scope that runs the served source and records what each handler does. */
function runWorker(source: string) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
    skipWaiting: vi.fn(() => Promise.resolve()),
    clients: { claim: vi.fn(() => Promise.resolve()) },
    registration: { unregister: vi.fn(() => Promise.resolve(true)) },
    location: { origin: ORIGIN },
  };
  new Function("self", source)(scope);
  const fetchEvent = (url: string, init: { method?: string; mode?: string; headers?: Record<string, string> } = {}) => {
    const respondWith = vi.fn();
    listeners.fetch?.({
      request: { url, method: init.method ?? "GET", mode: init.mode ?? "cors", headers: new Headers(init.headers) },
      respondWith,
      waitUntil: vi.fn(),
    });
    return respondWith;
  };
  return { listeners, scope, fetchEvent };
}

describe("the served worker source", () => {
  it("is the tested rules, and answers only build files, icons and page loads", () => {
    vi.stubGlobal("caches", { open: vi.fn(() => new Promise(() => undefined)), keys: vi.fn(), delete: vi.fn() });
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const { listeners, fetchEvent } = runWorker(serviceWorkerSource(config, true));
    expect(Object.keys(listeners).sort()).toEqual(["activate", "fetch", "install", "message"]);
    expect(fetchEvent(`${ORIGIN}/_next/static/chunks/a.js`)).toHaveBeenCalledOnce();
    expect(fetchEvent(`${ORIGIN}/snaps`, { mode: "navigate" })).toHaveBeenCalledOnce();
    expect(fetchEvent(`${ORIGIN}/api/viewer/state`)).not.toHaveBeenCalled();
    expect(fetchEvent(`${ORIGIN}/snaps`, { headers: { RSC: "1" } })).not.toHaveBeenCalled();
    expect(fetchEvent(`${ORIGIN}/snaps`, { method: "POST" })).not.toHaveBeenCalled();
    expect(fetchEvent("https://3speak.tv/embed?v=a/b", { mode: "navigate" })).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("changes with the build, so a deploy installs a new worker", () => {
    expect(serviceWorkerSource(workerConfig("build-2"), true)).not.toBe(serviceWorkerSource(config, true));
  });

  it("with the kill switch off, is a worker that intercepts nothing, deletes our caches and unregisters", async () => {
    const deleted: string[] = [];
    vi.stubGlobal("caches", {
      keys: vi.fn(() => Promise.resolve([`${CACHE_PREFIX}assets-build-1`, `${CACHE_PREFIX}meta`, "other"])),
      delete: vi.fn((key: string) => Promise.resolve(deleted.push(key) > 0)),
    });
    const { listeners, scope } = runWorker(serviceWorkerSource(config, false));
    expect(Object.keys(listeners).sort()).toEqual(["activate", "install"]);
    listeners.install?.({});
    expect(scope.skipWaiting).toHaveBeenCalled();
    let done: Promise<unknown> = Promise.resolve();
    listeners.activate?.({ waitUntil: (promise: Promise<unknown>) => (done = promise) });
    await done;
    expect([...new Set(deleted)]).toEqual([`${CACHE_PREFIX}assets-build-1`, `${CACHE_PREFIX}meta`]);
    expect(scope.registration.unregister).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

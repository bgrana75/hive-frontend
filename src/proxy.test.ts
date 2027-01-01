import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LOGIN_REQUIRED_PATHS } from "@/config/routes";

const m = vi.hoisted(() => ({
  targetExists: vi.fn(),
  mirrorHolds: vi.fn(),
  verify: vi.fn(),
  mark: vi.fn(),
  served: vi.fn(),
  serverOrigin: undefined as string | undefined,
  indexing: false,
  browser: false,
  csp: "report-only" as string,
}));
vi.mock("@/config/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/env")>();
  const env = new Proxy(real.env, { get: (target, key) => (key === "SEARCH_INDEXING_ENABLED" ? m.indexing : key === "BROWSER_CHAIN_READS" ? m.browser : key === "CSP_MODE" ? m.csp : Reflect.get(target, key)) });
  return { ...real, env };
});
vi.mock("@/domain/existence/existence.data", () => ({ targetExists: m.targetExists, mirrorHolds: m.mirrorHolds }));
vi.mock("@/server/crawler-dns", () => ({ crawlerVerifier: { verify: m.verify } }));
vi.mock("@/server/request-access", () => ({ markRequestAccess: m.mark, countPageServed: m.served }));
vi.mock("@/config/server-origin", () => ({ nextServerOrigin: () => m.serverOrigin }));

import { config, proxy } from "./proxy";

const PAGE_LOAD = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };
const rewriteOf = (response: Response) => response.headers.get("x-middleware-rewrite");
const missingHeaderOf = (response: Response) => response.headers.get("x-middleware-request-x-hivebr-missing");

beforeEach(() => {
  vi.clearAllMocks();
  m.targetExists.mockResolvedValue("exists");
  m.mirrorHolds.mockResolvedValue("live");
  m.verify.mockResolvedValue(false);
  m.browser = false;
  m.serverOrigin = undefined;
  m.indexing = false;
  m.csp = "report-only";
});

describe("proxy: login", () => {
  it("runs on every page, never on API routes, Next.js assets or metadata files (the matcher must be literal for Next.js)", () => {
    const matches = (path: string) => config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(path));
    for (const path of [...LOGIN_REQUIRED_PATHS, "/", "/snaps", "/@alice", "/@alice.bob/a-post", "/c/hive-1", "/t/x", "/pt-BR/snaps", "/_missing"]) {
      expect(matches(path), path).toBe(true);
    }
    for (const path of ["/api/viewer/state", "/api", "/_next/static/chunks/a.js", "/icon", "/apple-icon", "/app-icon/192", "/sw.js", "/robots.txt", "/sitemap.xml", "/sitemaps/sitemap/posts-0.xml"]) {
      expect(matches(path), path).toBe(false);
    }
    // Language-named PWA files go through it like any page (the URL names the language: no rewrite).
    for (const path of ["/pt-BR/manifest.webmanifest", "/pt-BR/offline", "/@icon", "/icons"]) expect(matches(path), path).toBe(true);
  });

  it("sends a visitor without a session cookie to login, with the way back", async () => {
    const response = await proxy(new NextRequest("http://localhost:3400/notifications?tab=all"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3400/login?next=%2Fnotifications%3Ftab%3Dall");
  });

  it("lets a request with a session cookie through (the page still checks the session itself)", async () => {
    for (const cookie of ["session=abc", "__Host-session=abc"]) {
      const response = await proxy(new NextRequest("http://localhost:3400/submit", { headers: { cookie } }));
      expect(response.headers.get("location")).toBeNull();
    }
  });
});

describe("proxy: a 404 status for unknown pages", () => {
  it("answers a form that can never exist without a lookup: rewrite to the not-found page, kind in a header, not cached", async () => {
    for (const [path, kind] of [
      ["/t/%23%23%23", "topic"],
      ["/c/notacommunity", "community"],
      ["/@a", "account"],
      ["/@x/BAD%20PERMLINK", "post"],
    ] as const) {
      const response = await proxy(new NextRequest(`http://localhost:3400${path}`, { headers: PAGE_LOAD }));
      expect(rewriteOf(response), path).toBe("http://localhost:3400/en/_missing");
      expect(missingHeaderOf(response), path).toBe(kind);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(m.targetExists).not.toHaveBeenCalled();
  });

  it("looks up a well-formed target and answers 404 only when the lookup says missing", async () => {
    m.targetExists.mockResolvedValue("missing");
    const missing = await proxy(new NextRequest("http://localhost:3400/@alice/no-such-post", { headers: PAGE_LOAD }));
    expect(m.targetExists).toHaveBeenCalledWith({ kind: "post", author: "alice", permlink: "no-such-post" });
    expect(missingHeaderOf(missing)).toBe("post");

    for (const answer of ["exists", null]) {
      m.targetExists.mockResolvedValue(answer);
      const response = await proxy(new NextRequest("http://localhost:3400/@alice", { headers: PAGE_LOAD }));
      expect(rewriteOf(response)).toBe("http://localhost:3400/en/user/alice");
    }
  });

  it("lets the request through when the lookup takes longer than its budget", async () => {
    vi.useFakeTimers();
    m.targetExists.mockReturnValue(new Promise(() => {}));
    const pending = proxy(new NextRequest("http://localhost:3400/c/hive-1", { headers: PAGE_LOAD }));
    await vi.advanceTimersByTimeAsync(1_500);
    expect(rewriteOf(await pending)).toBe("http://localhost:3400/en/c/hive-1");
    vi.useRealTimers();
  });

  it("leaves client navigations, prefetches, actions, redirects-to-be and topics alone", async () => {
    const requests = [
      new NextRequest("http://localhost:3400/@alice/x", { headers: { rsc: "1" } }),
      // What the proxy sees of a router fetch: Next.js has stripped RSC, but Fetch Metadata stays.
      new NextRequest("http://localhost:3400/@alice/x", { headers: { accept: "*/*", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" } }),
      new NextRequest("http://localhost:3400/@alice/x", { headers: { accept: "*/*" } }),
      new NextRequest("http://localhost:3400/@alice/x", { headers: { ...PAGE_LOAD, "next-router-prefetch": "1" } }),
      new NextRequest("http://localhost:3400/@alice/x", { method: "POST", headers: { ...PAGE_LOAD, "next-action": "abc" } }),
      new NextRequest("http://localhost:3400/@Alice", { headers: PAGE_LOAD }),
      new NextRequest("http://localhost:3400/t/hive-123", { headers: PAGE_LOAD }),
      new NextRequest("http://localhost:3400/t/photography", { headers: PAGE_LOAD }),
    ];
    for (const request of requests) expect(missingHeaderOf(await proxy(request))).toBeNull();
    expect(m.targetExists).not.toHaveBeenCalled();
  });
});

describe("proxy: a deep page no source can read now (the Hive API budget spent)", () => {
  it("answers an anonymous page load 503 + Retry-After for that URL only, not cached, not indexed", async () => {
    m.targetExists.mockResolvedValue("unavailable");
    const response = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: PAGE_LOAD }));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("120");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(rewriteOf(response)).toBeNull();
  });

  it("renders it for a signed-in reader, and for client navigations (the page shows its own state)", async () => {
    m.targetExists.mockResolvedValue("unavailable");
    const signedIn = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: { ...PAGE_LOAD, cookie: "session=abc" } }));
    expect(signedIn.status).toBe(200);
    expect(rewriteOf(signedIn)).toBe("http://localhost:3400/en/post/alice/old-post");
    const navigation = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: { rsc: "1" } }));
    expect(navigation.status).toBe(200);
  });

  it("leaves pages that need no chain read alone: the home page, Snaps, Videos; a mirrored target answers from the mirror", async () => {
    m.targetExists.mockResolvedValue("unavailable");
    for (const path of ["/", "/snaps", "/videos", "/t/photography"]) {
      const response = await proxy(new NextRequest(`http://localhost:3400${path}`, { headers: PAGE_LOAD }));
      expect(response.status, path).toBe(200);
    }
    expect(m.targetExists).not.toHaveBeenCalled();
    m.targetExists.mockResolvedValue("exists");
    for (const path of ["/c/hive-1", "/@mengao", "/@mengao/a-mirrored-post"]) {
      expect((await proxy(new NextRequest(`http://localhost:3400${path}`, { headers: PAGE_LOAD }))).status, path).toBe(200);
    }
  });
});

describe("proxy: the reader's language", () => {
  const PT = { "accept-language": "pt-BR,pt;q=0.9,en;q=0.8" };

  it("serves an unprefixed URL in the reader's language by an internal rewrite to its route, query kept", async () => {
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/snaps?app=peak", { headers: PT })))).toBe("http://localhost:3400/pt-BR/snaps?app=peak");
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/", { headers: PT })))).toBe("http://localhost:3400/pt-BR");
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/@alice/a-post", { headers: { ...PT, rsc: "1" } })))).toBe("http://localhost:3400/pt-BR/post/alice/a-post");
    for (const headers of [{}, { "accept-language": "en-GB,en;q=0.9" }, { "accept-language": "de-DE" }] as Record<string, string>[]) {
      expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/snaps", { headers })))).toBe("http://localhost:3400/en/snaps");
    }
  });

  it("serves any Spanish browser in the one Spanish, and its own prefix as it is", async () => {
    for (const lang of ["es-VE,es;q=0.9", "es-ES", "es-419,es;q=0.9,en;q=0.5"]) {
      expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/snaps", { headers: { "accept-language": lang } })))).toBe("http://localhost:3400/es/snaps");
    }
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/es/snaps", { headers: PT })))).toBeNull();
  });

  it("rewrites English in the proxy too, so the client router sees the query the page was rendered with", async () => {
    // A next.config.ts rewrite would answer `x-nextjs-rewritten-query: ""`, and the router would reuse `/` for these.
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/?sort=following", { headers: { rsc: "1" } })))).toBe("http://localhost:3400/en?sort=following");
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/@alice?view=blog")))).toBe("http://localhost:3400/en/user/alice?view=blog");
  });

  it("takes the switcher's cookie before the browser's languages", async () => {
    const english = await proxy(new NextRequest("http://localhost:3400/snaps", { headers: { ...PT, cookie: "NEXT_LOCALE=en" } }));
    expect(rewriteOf(english)).toBe("http://localhost:3400/en/snaps");
    const portuguese = await proxy(new NextRequest("http://localhost:3400/snaps", { headers: { cookie: "NEXT_LOCALE=pt-BR" } }));
    expect(rewriteOf(portuguese)).toBe("http://localhost:3400/pt-BR/snaps");
  });

  it("ignores a cookie naming a language no longer offered: the browser's language decides", async () => {
    const stale = await proxy(new NextRequest("http://localhost:3400/snaps", { headers: { ...PT, cookie: "NEXT_LOCALE=xx" } }));
    expect(rewriteOf(stale)).toBe("http://localhost:3400/pt-BR/snaps");
  });

  it("serves a URL that names its language as it is, whatever the reader prefers", async () => {
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/en/snaps", { headers: PT })))).toBeNull();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/pt-BR/snaps", { headers: { cookie: "NEXT_LOCALE=en" } })))).toBeNull();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/pt-BR/@alice", { headers: { cookie: "NEXT_LOCALE=en" } })))).toBe("http://localhost:3400/pt-BR/user/alice");
  });

  it("checks existence and login on the path without its language, and answers not-found in the reader's language", async () => {
    m.targetExists.mockResolvedValue("missing");
    const missing = await proxy(new NextRequest("http://localhost:3400/pt-BR/@alice/no-such-post", { headers: PAGE_LOAD }));
    expect(m.targetExists).toHaveBeenCalledWith({ kind: "post", author: "alice", permlink: "no-such-post" });
    expect(rewriteOf(missing)).toBe("http://localhost:3400/pt-BR/_missing");
    const viaCookie = await proxy(new NextRequest("http://localhost:3400/@alice/no-such-post", { headers: { ...PAGE_LOAD, ...PT } }));
    expect(rewriteOf(viaCookie)).toBe("http://localhost:3400/pt-BR/_missing");
    const login = await proxy(new NextRequest("http://localhost:3400/pt-BR/submit"));
    expect(login.headers.get("location")).toBe("http://localhost:3400/login?next=%2Fpt-BR%2Fsubmit");
  });

  it("serves English instead of failing where a rewrite cannot stay inside the server (loopback IP)", async () => {
    m.serverOrigin = "http://127.0.0.1:4020";
    const response = await proxy(new NextRequest("http://localhost:4020/snaps", { headers: PT }));
    expect(rewriteOf(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy: behind a reverse proxy", () => {
  // What Next.js gives the proxy behind Caddy: the forwarded protocol with its own host and port.
  const behindCaddy = { ...PAGE_LOAD, host: "hivebr.app", "x-forwarded-proto": "https", "x-forwarded-host": "hivebr.app" };

  it("rewrites to the same origin the request has, forwarded protocol included, so Next.js serves it internally", async () => {
    m.serverOrigin = "http://localhost:4020";
    m.targetExists.mockResolvedValue("missing");
    const request = new NextRequest("https://localhost:4020/@zzqqxx5", { headers: behindCaddy });
    const response = await proxy(request);
    const target = new URL(rewriteOf(response) ?? "");
    expect(target.origin).toBe(request.nextUrl.origin);
    expect(target.pathname).toBe("/en/_missing");
  });

  it("lets the page answer instead of rewriting when the server was started on a loopback IP (the rewrite would leave the server)", async () => {
    m.serverOrigin = "http://127.0.0.1:4020";
    m.targetExists.mockResolvedValue("missing");
    const response = await proxy(new NextRequest("https://localhost:4020/@zzqqxx5", { headers: behindCaddy }));
    expect(rewriteOf(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects to login on the same origin: the Location stays relative to the public host", async () => {
    const response = await proxy(new NextRequest("https://localhost:4020/submit", { headers: behindCaddy }));
    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/login");
  });
});

describe("proxy: the search-indexing header (docs/SEO.md)", () => {
  const robotsOf = (response: Response) => response.headers.get("x-robots-tag");

  it("marks every page noindex, nofollow while the switch is off, in every language form", async () => {
    for (const path of ["/", "/@alice/a-post", "/pt-BR/snaps", "/es", "/c/hive-123456"]) {
      expect(robotsOf(await proxy(new NextRequest(`http://localhost:3400${path}`, { headers: PAGE_LOAD }))), path).toBe("noindex, nofollow");
    }
  });

  it("leaves pages to their own metadata once the switch is on", async () => {
    m.indexing = true;
    for (const path of ["/", "/@alice/a-post", "/pt-BR/snaps"]) {
      expect(robotsOf(await proxy(new NextRequest(`http://localhost:3400${path}`, { headers: PAGE_LOAD }))), path).toBeNull();
    }
  });

  it("always marks its 404s noindex", async () => {
    m.indexing = true;
    const response = await proxy(new NextRequest("http://localhost:3400/c/notacommunity", { headers: PAGE_LOAD }));
    expect(rewriteOf(response)).toBe("http://localhost:3400/en/_missing");
    expect(robotsOf(response)).toBe("noindex, nofollow");
  });
});

describe("proxy: the reader's browser reads the chain (BROWSER_CHAIN_READS, docs/HAFSQL_NOTES.md §20)", () => {
  beforeEach(() => {
    m.browser = true;
    m.mirrorHolds.mockResolvedValue("absent");
  });

  it("serves an anonymous page load of a post the mirror does not hold the shell: no chain lookup, 200, noindex, canonical, not shared-cached", async () => {
    const response = await proxy(new NextRequest("http://localhost:3400/pt-BR/@alice/old-post?sort=new", { headers: PAGE_LOAD }));
    expect(response.status).toBe(200);
    expect(rewriteOf(response)).toBe("http://localhost:3400/pt-BR/chain-view/post");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("link")).toBe('<https://hivebr.app/@alice/old-post>; rel="canonical"');
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(m.targetExists).not.toHaveBeenCalled();
    expect(m.mark).toHaveBeenCalledWith({ browserReads: true });
    expect(m.served).toHaveBeenCalledWith("post", "shell");
  });

  it("renders a post the mirror holds as its page, marked (comments and author card read in the browser); one the mirror knows deleted is its 404", async () => {
    m.mirrorHolds.mockResolvedValue("live");
    const live = await proxy(new NextRequest("http://localhost:3400/@alice/a-post", { headers: PAGE_LOAD }));
    expect(rewriteOf(live)).toBe("http://localhost:3400/en/post/alice/a-post");
    expect(m.mark).toHaveBeenCalledWith({ browserReads: true });
    expect(m.served).toHaveBeenCalledWith("post", "browser-view");
    m.mirrorHolds.mockResolvedValue("deleted");
    expect(missingHeaderOf(await proxy(new NextRequest("http://localhost:3400/@alice/gone", { headers: PAGE_LOAD })))).toBe("post");
    expect(m.targetExists).not.toHaveBeenCalled();
  });

  it("marks client navigations and prefetches of such a post (their page renders the browser view), never a Server Action", async () => {
    const navigation = await proxy(new NextRequest("http://localhost:3400/@alice/x", { headers: { accept: "*/*", "sec-fetch-dest": "empty" } }));
    expect(rewriteOf(navigation)).toBe("http://localhost:3400/en/post/alice/x");
    expect(m.mark).toHaveBeenCalledWith({ browserReads: true });
    m.mark.mockClear();
    await proxy(new NextRequest("http://localhost:3400/@alice/x", { method: "POST", headers: { "next-action": "abc" } }));
    expect(m.mark).not.toHaveBeenCalled();
  });

  it("serves a profile the mirror does not know the account shell, one it knows its page marked (header read in the browser)", async () => {
    const shell = await proxy(new NextRequest("http://localhost:3400/@alice", { headers: PAGE_LOAD }));
    expect(rewriteOf(shell)).toBe("http://localhost:3400/en/chain-view/account");
    expect(shell.headers.get("link")).toBe('<https://hivebr.app/@alice>; rel="canonical"');
    expect(m.served).toHaveBeenCalledWith("account", "shell");
    m.mirrorHolds.mockResolvedValue("live");
    const known = await proxy(new NextRequest("http://localhost:3400/@bob/snaps", { headers: PAGE_LOAD }));
    expect(rewriteOf(known)).toBe("http://localhost:3400/en/user/bob/snaps");
    expect(m.mark).toHaveBeenCalledWith({ browserReads: true });
    expect(m.served).toHaveBeenCalledWith("account", "browser-view");
    expect(m.targetExists).not.toHaveBeenCalled();
  });

  it("marks every profile section with no chain lookup, counts client navigations too, and leaves communities and topics to the usual checks", async () => {
    await proxy(new NextRequest("http://localhost:3400/@alice/x", { headers: { accept: "*/*" } }));
    expect(m.served).toHaveBeenCalledWith("post", "browser-view");
    m.mark.mockClear();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/@alice/wallet", { headers: PAGE_LOAD })))).toBe("http://localhost:3400/en/user/alice/wallet");
    expect(m.mark).toHaveBeenCalledWith({ browserReads: true });
    expect(m.served).toHaveBeenCalledWith("account", "browser-view");
    expect(m.targetExists).not.toHaveBeenCalled();
    m.mark.mockClear();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3400/c/hive-12345", { headers: PAGE_LOAD })))).toBe("http://localhost:3400/en/c/hive-12345");
    expect(m.targetExists).toHaveBeenCalledTimes(1);
    expect(m.mark).not.toHaveBeenCalled();
  });

  it("serves signed-in readers and verified search engines as before (the existence lookup, the server's reads)", async () => {
    const signedIn = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: { ...PAGE_LOAD, cookie: "session=abc" } }));
    expect(rewriteOf(signedIn)).toBe("http://localhost:3400/en/post/alice/old-post");
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.served).toHaveBeenCalledWith("post", "signed-in");

    m.verify.mockResolvedValue(true);
    const crawler = await proxy(
      new NextRequest("http://localhost:3400/@alice/old-post", { headers: { ...PAGE_LOAD, "user-agent": "Googlebot/2.1", "cf-connecting-ip": "66.249.66.1" } }),
    );
    expect(m.verify).toHaveBeenCalledWith("66.249.66.1", "Googlebot/2.1");
    expect(rewriteOf(crawler)).toBe("http://localhost:3400/en/post/alice/old-post");
    expect(m.mark).toHaveBeenCalledWith({ crawler: true });
    expect(m.mark).not.toHaveBeenCalledWith({ browserReads: true });
    expect(m.targetExists).toHaveBeenCalledTimes(2);
  });

  it("gives an unverified claim to be a search engine the shell, like any anonymous reader", async () => {
    const response = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: { ...PAGE_LOAD, "user-agent": "Googlebot/2.1" } }));
    expect(rewriteOf(response)).toBe("http://localhost:3400/en/chain-view/post");
  });
});

describe("proxy: Content-Security-Policy", () => {
  const nonceOf = (value: string | null) => value?.match(/'nonce-([^']+)'/)?.[1];

  it("puts the same fresh policy on the response and on the request (Next.js reads the nonce there)", async () => {
    const first = await proxy(new NextRequest("http://localhost:3400/snaps", { headers: PAGE_LOAD }));
    const sent = first.headers.get("content-security-policy-report-only");
    expect(nonceOf(sent)).toBeTruthy();
    expect(first.headers.get("x-middleware-request-content-security-policy-report-only")).toBe(sent);
    const second = await proxy(new NextRequest("http://localhost:3400/snaps", { headers: PAGE_LOAD }));
    expect(nonceOf(second.headers.get("content-security-policy-report-only"))).not.toBe(nonceOf(sent));
  });

  it("enforces when CSP_MODE=enforce, sends nothing when off", async () => {
    m.csp = "enforce";
    const enforced = await proxy(new NextRequest("http://localhost:3400/", { headers: PAGE_LOAD }));
    expect(enforced.headers.get("content-security-policy")).toMatch(/script-src 'self' 'nonce-/);
    expect(enforced.headers.get("content-security-policy-report-only")).toBeNull();
    m.csp = "off";
    const off = await proxy(new NextRequest("http://localhost:3400/", { headers: PAGE_LOAD }));
    expect(off.headers.get("content-security-policy")).toBeNull();
    expect(off.headers.get("content-security-policy-report-only")).toBeNull();
  });

  it("covers the browser-read shell and marked pages too (their nonce reaches the page through the request)", async () => {
    m.browser = true;
    m.mirrorHolds.mockResolvedValue("absent");
    const shell = await proxy(new NextRequest("http://localhost:3400/@alice/old-post", { headers: PAGE_LOAD }));
    expect(rewriteOf(shell)).toBe("http://localhost:3400/en/chain-view/post");
    expect(shell.headers.get("x-middleware-request-content-security-policy-report-only")).toBe(shell.headers.get("content-security-policy-report-only"));
    m.mirrorHolds.mockResolvedValue("live");
    const marked = await proxy(new NextRequest("http://localhost:3400/@alice/a-post", { headers: PAGE_LOAD }));
    expect(marked.headers.get("x-middleware-request-content-security-policy-report-only")).toBeTruthy();
    m.mirrorHolds.mockResolvedValue("deleted");
    const gone = await proxy(new NextRequest("http://localhost:3400/@alice/gone", { headers: PAGE_LOAD }));
    expect(gone.headers.get("x-middleware-request-content-security-policy-report-only")).toBeTruthy();
  });

  it("covers the not-found rewrite too", async () => {
    const response = await proxy(new NextRequest("http://localhost:3400/@a", { headers: PAGE_LOAD }));
    expect(missingHeaderOf(response)).toBe("account");
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).toBe(response.headers.get("content-security-policy-report-only"));
  });
});

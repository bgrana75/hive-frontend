import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LOGIN_REQUIRED_PATHS } from "@/config/routes";

const m = vi.hoisted(() => ({ targetExists: vi.fn(), serverOrigin: undefined as string | undefined }));
vi.mock("@/domain/existence/existence.data", () => ({ targetExists: m.targetExists }));
vi.mock("@/config/server-origin", () => ({ nextServerOrigin: () => m.serverOrigin }));

import { config, proxy } from "./proxy";

const PAGE_LOAD = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };
const rewriteOf = (response: Response) => response.headers.get("x-middleware-rewrite");
const missingHeaderOf = (response: Response) => response.headers.get("x-middleware-request-x-hivebr-missing");

beforeEach(() => {
  vi.clearAllMocks();
  m.targetExists.mockResolvedValue("exists");
  m.serverOrigin = undefined;
});

describe("proxy: login", () => {
  it("runs on every page that needs login (the matcher must be literal for Next.js)", () => {
    for (const path of LOGIN_REQUIRED_PATHS) expect(config.matcher).toContain(path);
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
      expect(rewriteOf(response), path).toBe("http://localhost:3400/_missing");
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
      expect(rewriteOf(response)).toBeNull();
    }
  });

  it("lets the request through when the lookup takes longer than its budget", async () => {
    vi.useFakeTimers();
    m.targetExists.mockReturnValue(new Promise(() => {}));
    const pending = proxy(new NextRequest("http://localhost:3400/c/hive-1", { headers: PAGE_LOAD }));
    await vi.advanceTimersByTimeAsync(1_500);
    expect(rewriteOf(await pending)).toBeNull();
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
    for (const request of requests) expect(rewriteOf(await proxy(request))).toBeNull();
    expect(m.targetExists).not.toHaveBeenCalled();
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
    expect(target.pathname).toBe("/_missing");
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

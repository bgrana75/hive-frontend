import "server-only";

import { Server, type IncomingMessage, type ServerResponse } from "node:http";

import { env } from "@/config/env";
import { SESSION_COOKIE } from "@/domain/session/session";
import { withRequestAccess, type RequestAccess } from "@/server/request-access";
import { singleton } from "@/server/singleton";

/**
 * Admission control for the web process: how many requests it renders at once.
 *
 * Node renders on one thread and Next.js starts every request it is given at once. When requests
 * arrive faster than pages render (crawlers asking for thousands of distinct posts and profiles,
 * none cached), the renders in progress pile up, each holding its page (about 8 MB of heap for a
 * post page, measured), until the heap limit aborts the process: the 2027-01-01 incident. Here:
 *
 * - at most `maxInFlight` requests are rendered at once (RENDER_MAX_IN_FLIGHT);
 * - a page load beyond that waits up to `maxWaitMs` for a slot in a queue of `maxQueued`
 *   (RENDER_MAX_QUEUED), then is answered 503 with Retry-After and `Cache-Control: no-store`;
 * - a router prefetch (`Next-Router-Prefetch`) is shed first: it never waits, and is refused as soon
 *   as half the slots are taken;
 * - signed-in readers (a session cookie) and /api/health are counted but never queued or refused;
 *   Next.js's own files are not counted.
 *
 * It sits in front of the HTTP server (installed by src/instrumentation.ts) because only there is the
 * end of a request visible: the proxy runs before the render and never learns when it ends.
 * docs/HAFSQL_NOTES.md §16 "Overload".
 */
export const ADMISSION = {
  maxInFlight: env.RENDER_MAX_IN_FLIGHT,
  maxQueued: env.RENDER_MAX_QUEUED,
  /** The longest a page load waits for a slot before it is answered 503. */
  maxWaitMs: 5_000,
  /** Seconds a refused client is asked to wait. */
  retryAfterSeconds: 30,
};

export type AdmissionLimits = typeof ADMISSION;

/** How a request is treated: `exempt` always starts, `prefetch` never waits, `page` may wait. */
export type AdmissionClass = "exempt" | "prefetch" | "page";

export interface AdmissionStats {
  /** Requests being served now (exempt ones included). */
  inFlight: number;
  /** Page loads waiting for a slot. */
  queued: number;
  /**
   * Refused with 503 since the process started: page loads and prefetches beyond the limits, and
   * anonymous requests refused because the Hive API budget was spent (`overload`).
   */
  shed: { page: number; prefetch: number; overload: number };
  maxInFlight: number;
  maxQueued: number;
}

export interface Admission {
  /**
   * Resolves true when the request may start (then call `done` once it has ended), false when refused
   * or when `gone` aborts while it waits (then it is out of the queue, holds no slot and is not counted
   * as shed).
   */
  admit(kind: AdmissionClass, gone?: AbortSignal): Promise<boolean>;
  done(): void;
  /** Counts a request refused for overload (see `installAdmission`'s `overloaded`). */
  shedOverload(): void;
  stats(): AdmissionStats;
}

/** The counting and queueing, without HTTP. */
export function createAdmission(limits: AdmissionLimits = ADMISSION): Admission {
  let inFlight = 0;
  const shed = { page: 0, prefetch: 0, overload: 0 };
  const queue: { start: () => void }[] = [];

  const start = () => {
    inFlight += 1;
    return true;
  };
  const refuse = (kind: "page" | "prefetch") => {
    shed[kind] += 1;
    return false;
  };

  return {
    admit(kind, gone) {
      if (gone?.aborted) return Promise.resolve(false);
      if (kind === "exempt") return Promise.resolve(start());
      if (kind === "prefetch") return Promise.resolve(inFlight < limits.maxInFlight / 2 ? start() : refuse("prefetch"));
      if (inFlight < limits.maxInFlight && queue.length === 0) return Promise.resolve(start());
      if (queue.length >= limits.maxQueued) return Promise.resolve(refuse("page"));
      return new Promise<boolean>((resolve) => {
        const leave = () => {
          clearTimeout(timer);
          gone?.removeEventListener("abort", onGone);
          const at = queue.indexOf(entry);
          if (at >= 0) queue.splice(at, 1);
        };
        const onGone = () => {
          leave();
          resolve(false);
        };
        const entry = {
          start: () => {
            leave();
            resolve(start());
          },
        };
        const timer = setTimeout(() => {
          leave();
          resolve(refuse("page"));
        }, limits.maxWaitMs);
        gone?.addEventListener("abort", onGone, { once: true });
        queue.push(entry);
      });
    },
    shedOverload() {
      shed.overload += 1;
    },
    done() {
      inFlight = Math.max(0, inFlight - 1);
      while (inFlight < limits.maxInFlight && queue.length > 0) queue[0].start();
    },
    stats: () => ({ inFlight, queued: queue.length, shed: { ...shed }, maxInFlight: limits.maxInFlight, maxQueued: limits.maxQueued }),
  };
}

/** Next.js's own files and the app's static ones: cheap, and a page needs them. Never counted. */
const UNCOUNTED = /^\/(?:_next\/static\/|_next\/image|favicon\.ico|sw\.js|robots\.txt|app-icon\/|icon(?:$|\?)|apple-icon(?:$|\?))/;
/** Never refused: the deploy script and monitoring must always get an answer. */
const EXEMPT_PATHS = /^\/api\/health(?:$|\?)/;

/** Whether a Cookie header carries a session cookie (a signed-in reader). */
export function hasSessionCookie(cookieHeader: string | string[] | undefined): boolean {
  if (!cookieHeader) return false;
  return (Array.isArray(cookieHeader) ? cookieHeader.join(";") : cookieHeader).split(";").some((part) => {
    const name = part.trim().split("=")[0];
    return name === SESSION_COOKIE.secure || name === SESSION_COOKIE.insecure;
  });
}

/** How a request is admitted, or null when it is not counted at all. Pure. */
export function admissionClassOf(url: string, headers: Readonly<Record<string, string | string[] | undefined>>): AdmissionClass | null {
  if (UNCOUNTED.test(url)) return null;
  if (EXEMPT_PATHS.test(url) || hasSessionCookie(headers.cookie)) return "exempt";
  return headers["next-router-prefetch"] !== undefined ? "prefetch" : "page";
}

const processAdmission = () => singleton("admission", () => createAdmission());
const store = globalThis as typeof globalThis & { __admissionInstalled?: boolean };
/** Server prototypes already patched (Server itself once per process; tests patch subclasses). */
const patched = new WeakSet<Server>();

/** The process's admission counts (for /api/health); null where it is not installed (tests, jobs). */
export function admissionStats(): AdmissionStats | null {
  return store.__admissionInstalled ? processAdmission().stats() : null;
}

/**
 * Puts admission control in front of every HTTP server of this process (Next.js's included): each
 * `request` event reaches its listeners only once admitted. Called once, from src/instrumentation.ts.
 */
export function installAdmission(
  server: { prototype: Server } = Server,
  admission: Admission = processAdmission(),
  { overloaded = () => false }: { overloaded?: () => boolean } = {},
): void {
  if (patched.has(server.prototype)) return;
  patched.add(server.prototype);
  if (server === Server) store.__admissionInstalled = true;
  const original = server.prototype.emit as (this: Server, event: string | symbol, ...args: unknown[]) => boolean;
  const emit = (target: Server, event: string | symbol, args: unknown[]) => original.apply(target, [event, ...args]);
  server.prototype.emit = function (this: Server, event: string | symbol, ...args: unknown[]): boolean {
    if (event !== "request") return emit(this, event, args);
    const [request, response] = args as [IncomingMessage, ServerResponse];
    // Who the request is for, set once here for the gateways (src/server/request-access.ts).
    const cookie = request.headers.cookie;
    const access: RequestAccess = { signedIn: hasSessionCookie(cookie), healthCheck: EXEMPT_PATHS.test(request.url ?? "") };
    const forward = () => withRequestAccess(access, () => emit(this, event, args));
    const kind = admissionClassOf(request.url ?? "", request.headers);
    if (kind === null) return forward();
    if (kind !== "exempt" && !access.signedIn && overloaded()) {
      // The Hive API budget is spent and anonymous pages are served from it: refuse now rather
      // than render a page of errors (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL").
      admission.shedOverload();
      refuseWith503(request, response);
      return true;
    }
    // Watch the connection from the start: a client that leaves while queued gives up its place, and
    // one that leaves at any later point frees its slot, exactly once.
    const gone = new AbortController();
    let holding = false;
    const release = () => {
      if (!holding) return;
      holding = false;
      admission.done();
    };
    // The response's "close" covers its end and a lost connection; the socket's also covers a
    // pipelined request whose response is not yet the socket's current one.
    const socket = request.socket;
    const onClose = () => {
      response.off("close", onClose);
      socket.off("close", onClose);
      gone.abort();
      release();
    };
    response.once("close", onClose);
    socket.once("close", onClose);
    void admission.admit(kind, gone.signal).then((admitted) => {
      if (admitted) holding = true;
      if (gone.signal.aborted || isClosed(request, response)) {
        onClose();
        return;
      }
      if (!admitted) {
        refuseWith503(request, response);
        return;
      }
      forward();
    });
    return true;
  } as Server["emit"];
}

const refuseWith503 = (request: IncomingMessage, response: ServerResponse) => {
  response.writeHead(503, { "Retry-After": String(ADMISSION.retryAfterSeconds), "Cache-Control": "no-store", "Content-Type": "text/plain" });
  response.end(request.method === "HEAD" ? undefined : "Busy, please retry later.\n");
};

/** Whether the client has gone: nothing more can be written to it. */
const isClosed = (request: IncomingMessage, response: ServerResponse): boolean =>
  response.destroyed || response.writableEnded || request.socket.destroyed;

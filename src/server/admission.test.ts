import { afterEach, describe, expect, it, vi } from "vitest";

import { Agent, Server, request as httpRequest, type ClientRequest, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { currentRequestAccess } from "./request-access";
import { admissionClassOf, createAdmission, installAdmission } from "./admission";

const limits = { maxInFlight: 4, maxQueued: 2, maxWaitMs: 5_000, retryAfterSeconds: 30 };

afterEach(() => vi.useRealTimers());

describe("createAdmission", () => {
  it("starts up to maxInFlight at once, queues the next page loads and refuses beyond the queue", async () => {
    const admission = createAdmission(limits);
    for (let i = 0; i < 4; i++) expect(await admission.admit("page")).toBe(true);
    const waiting = [admission.admit("page"), admission.admit("page")];
    expect(await admission.admit("page")).toBe(false);
    expect(admission.stats()).toMatchObject({ inFlight: 4, queued: 2, shed: { page: 1, prefetch: 0 } });
    admission.done();
    admission.done();
    await expect(Promise.all(waiting)).resolves.toEqual([true, true]);
    expect(admission.stats()).toMatchObject({ inFlight: 4, queued: 0 });
  });

  it("refuses a queued page load that waited maxWaitMs", async () => {
    vi.useFakeTimers();
    const admission = createAdmission(limits);
    for (let i = 0; i < 4; i++) await admission.admit("page");
    const waiting = admission.admit("page");
    await vi.advanceTimersByTimeAsync(limits.maxWaitMs);
    await expect(waiting).resolves.toBe(false);
    expect(admission.stats()).toMatchObject({ queued: 0, shed: { page: 1 } });
  });

  it("sheds prefetches first: never queued, refused once half the slots are taken", async () => {
    const admission = createAdmission(limits);
    expect(await admission.admit("prefetch")).toBe(true);
    expect(await admission.admit("page")).toBe(true);
    expect(await admission.admit("prefetch")).toBe(false);
    expect(admission.stats().shed).toEqual({ page: 0, prefetch: 1, overload: 0 });
  });

  it("always starts exempt requests (signed in, health), counting them", async () => {
    const admission = createAdmission(limits);
    for (let i = 0; i < 10; i++) expect(await admission.admit("exempt")).toBe(true);
    expect(admission.stats().inFlight).toBe(10);
    // They fill the slots, so a page load now waits.
    void admission.admit("page");
    expect(admission.stats().queued).toBe(1);
  });
});

describe("admissionClassOf", () => {
  it("leaves Next.js's files uncounted, exempts health and sessions, and tells prefetches from page loads", () => {
    expect(admissionClassOf("/_next/static/chunks/a.js", {})).toBeNull();
    expect(admissionClassOf("/api/health", {})).toBe("exempt");
    expect(admissionClassOf("/@alice/post", { cookie: "theme=night; __Host-session=abc" })).toBe("exempt");
    expect(admissionClassOf("/@alice/post", { "next-router-prefetch": "1", rsc: "1" })).toBe("prefetch");
    expect(admissionClassOf("/@alice/post", { accept: "text/html" })).toBe("page");
    expect(admissionClassOf("/api/viewer/state", {})).toBe("page");
  });
});

describe("installAdmission on a real server", () => {
  /** A server whose `/slow` answers only when the test says so; `/fast` answers at once. */
  async function harness(limits = { maxInFlight: 2, maxQueued: 4, maxWaitMs: 5_000, retryAfterSeconds: 30 }, overloaded = () => false) {
    const admission = createAdmission(limits);
    class TestServer extends Server {}
    installAdmission(TestServer, admission, { overloaded });
    const pending: ServerResponse[] = [];
    let served = 0;
    const server = new TestServer((request, response) => {
      served += 1;
      if (request.url === "/slow") pending.push(response);
      else if (request.url === "/access") response.end(JSON.stringify(currentRequestAccess() ?? null));
      else response.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const agent = new Agent({ keepAlive: true, maxSockets: 20 });
    const get = (path: string, options: { signal?: AbortSignal; method?: string; cookie?: string } = {}) =>
      new Promise<{ status: number; body: string; request: ClientRequest }>((resolve, reject) => {
        const request = httpRequest({ host: "127.0.0.1", port, path, agent, method: options.method ?? "GET", signal: options.signal, headers: options.cookie ? { cookie: options.cookie } : {} }, (response) => {
          let body = "";
          response.on("data", (chunk: Buffer) => (body += chunk.toString()));
          response.on("end", () => resolve({ status: response.statusCode ?? 0, body, request }));
          response.on("error", reject);
        });
        request.on("error", reject);
        request.end();
      });
    const settle = async (check: () => boolean) => {
      for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
      expect(check()).toBe(true);
    };
    const close = async () => {
      agent.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    };
    return { admission, pending, get, settle, close, served: () => served };
  }

  it("a client that leaves while queued gives up its place, and the slots all come back", async () => {
    const h = await harness();
    const slow = [h.get("/slow"), h.get("/slow")];
    await h.settle(() => h.pending.length === 2);
    const leaving = new AbortController();
    const queued = h.get("/slow", { signal: leaving.signal }).catch(() => "aborted");
    await h.settle(() => h.admission.stats().queued === 1);
    leaving.abort();
    await expect(queued).resolves.toBe("aborted");
    await h.settle(() => h.admission.stats().queued === 0);
    expect(h.admission.stats()).toMatchObject({ inFlight: 2, shed: { page: 0 } });
    for (const response of h.pending.splice(0)) response.end("done");
    await Promise.all(slow);
    await h.settle(() => h.admission.stats().inFlight === 0);
    expect(h.served()).toBe(2);
    await expect(h.get("/fast")).resolves.toMatchObject({ status: 200, body: "ok" });
    await h.settle(() => h.admission.stats().inFlight === 0);
    await h.close();
  });

  it("a request aborted mid-response frees its slot once", async () => {
    const h = await harness();
    const leaving = new AbortController();
    const aborted = h.get("/slow", { signal: leaving.signal }).catch(() => "aborted");
    await h.settle(() => h.pending.length === 1);
    h.pending[0].write("partial");
    leaving.abort();
    await aborted;
    await h.settle(() => h.admission.stats().inFlight === 0);
    h.pending[0].end();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.admission.stats().inFlight).toBe(0);
    await h.close();
  });

  it("frees the slot after each request on one keep-alive connection", async () => {
    const h = await harness({ maxInFlight: 1, maxQueued: 0, maxWaitMs: 5_000, retryAfterSeconds: 30 });
    for (let i = 0; i < 5; i++) {
      await expect(h.get("/fast")).resolves.toMatchObject({ status: 200 });
      await h.settle(() => h.admission.stats().inFlight === 0);
    }
    await h.close();
  });

  it("answers 503 beyond the queue (no body for HEAD) and ends at zero once every socket is closed", async () => {
    const h = await harness({ maxInFlight: 1, maxQueued: 1, maxWaitMs: 5_000, retryAfterSeconds: 30 });
    const slow = h.get("/slow");
    await h.settle(() => h.pending.length === 1);
    const queued = h.get("/fast");
    await h.settle(() => h.admission.stats().queued === 1);
    const refused = await h.get("/fast");
    expect(refused).toMatchObject({ status: 503, body: "Busy, please retry later.\n" });
    await expect(h.get("/fast", { method: "HEAD" })).resolves.toMatchObject({ status: 503, body: "" });
    const leaving = h.get("/slow").catch(() => "closed");
    await h.close();
    await Promise.allSettled([slow, queued, leaving]);
    await h.settle(() => h.admission.stats().inFlight === 0 && h.admission.stats().queued === 0);
    expect(h.admission.stats().inFlight).toBeGreaterThanOrEqual(0);
  });

  it("tells the gateways who each request is for: a session cookie is a signed-in reader", async () => {
    const h = await harness();
    await expect(h.get("/access", { cookie: "theme=night; __Host-session=abc" })).resolves.toMatchObject({ body: JSON.stringify({ signedIn: true, healthCheck: false }) });
    await expect(h.get("/access")).resolves.toMatchObject({ body: JSON.stringify({ signedIn: false, healthCheck: false }) });
    expect(currentRequestAccess()).toBeUndefined();
    await h.close();
  });

  it("sheds anonymous requests while overloaded (the Hive API budget is spent), never signed-in ones", async () => {
    const h = await harness(undefined, () => true);
    await expect(h.get("/fast")).resolves.toMatchObject({ status: 503 });
    await expect(h.get("/fast", { cookie: "session=abc" })).resolves.toMatchObject({ status: 200 });
    expect(h.admission.stats().shed.overload).toBe(1);
    await h.close();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { admissionClassOf, createAdmission } from "./admission";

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
    expect(admission.stats().shed).toEqual({ page: 0, prefetch: 1 });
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

import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const { clientIpFrom, isNotCrossSiteFrom, isSameOriginFrom } = await import("./request");

const from = (values: Record<string, string>) => (name: string) => values[name] ?? null;

describe("request facts", () => {
  it("client IP: Cloudflare's header, then X-Real-IP, then the last X-Forwarded-For hop", () => {
    expect(clientIpFrom(from({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" }))).toBe("1.1.1.1");
    expect(clientIpFrom(from({ "x-real-ip": "2.2.2.2" }))).toBe("2.2.2.2");
    expect(clientIpFrom(from({ "x-forwarded-for": "6.6.6.6 (spoofed), 3.3.3.3" }))).toBe("3.3.3.3");
    expect(clientIpFrom(from({}))).toBe("unknown");
  });

  it("same origin: the Origin header's host must be the host the request was sent to", () => {
    expect(isSameOriginFrom(from({ origin: "https://hivebr.app", host: "hivebr.app" }))).toBe(true);
    expect(isSameOriginFrom(from({ origin: "https://hivebr.app", host: "127.0.0.1:4020", "x-forwarded-host": "hivebr.app" }))).toBe(true);
    expect(isSameOriginFrom(from({ origin: "https://evil.example", host: "hivebr.app" }))).toBe(false);
    expect(isSameOriginFrom(from({ host: "hivebr.app" }))).toBe(false);
    expect(isSameOriginFrom(from({ origin: "null", host: "hivebr.app" }))).toBe(false);
  });

  it("fetch metadata: same-origin and typed-in requests pass, other sites do not", () => {
    expect(isNotCrossSiteFrom(from({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isNotCrossSiteFrom(from({ "sec-fetch-site": "none" }))).toBe(true);
    expect(isNotCrossSiteFrom(from({}))).toBe(true);
    expect(isNotCrossSiteFrom(from({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isNotCrossSiteFrom(from({ "sec-fetch-site": "same-site" }))).toBe(false);
  });
});

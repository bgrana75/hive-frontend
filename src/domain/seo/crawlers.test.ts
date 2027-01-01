import { describe, expect, it, vi } from "vitest";

import { claimedEngineOf, createCrawlerVerifier, CRAWLER_VERIFICATION, hostBelongsTo, SEARCH_ENGINES, type DnsLookups } from "./crawlers";

const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const dns = (ptr: Record<string, string[]>, a: Record<string, string[]>): DnsLookups & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    reverse: async (ip) => (calls.push(`ptr ${ip}`), ptr[ip] ?? []),
    forward: async (host) => (calls.push(`a ${host}`), a[host] ?? []),
  };
};

describe("search engine verification", () => {
  it("reads the claim from the user agent only as a claim", () => {
    expect(claimedEngineOf(GOOGLEBOT)?.name).toBe("google");
    expect(claimedEngineOf("Mozilla/5.0 (compatible; bingbot/2.0)")?.name).toBe("bing");
    expect(claimedEngineOf("Mozilla/5.0 Safari")).toBeNull();
    expect(claimedEngineOf(null)).toBeNull();
    const google = SEARCH_ENGINES[0];
    expect(hostBelongsTo("crawl-66-249-66-1.googlebot.com.", google)).toBe(true);
    expect(hostBelongsTo("googlebot.com.evil.example", google)).toBe(false);
    expect(hostBelongsTo("evilgooglebot.com", google)).toBe(false);
  });

  it("verifies by reverse then forward DNS, once per IP for a day", async () => {
    const lookups = dns({ "66.249.66.1": ["crawl-66-249-66-1.googlebot.com"] }, { "crawl-66-249-66-1.googlebot.com": ["66.249.66.1"] });
    let now = 0;
    const verifier = createCrawlerVerifier(lookups, { now: () => now });
    expect(await verifier.verify("66.249.66.1", GOOGLEBOT)).toBe(true);
    expect(await verifier.verify("66.249.66.1", GOOGLEBOT)).toBe(true);
    expect(lookups.calls).toHaveLength(2);
    now += CRAWLER_VERIFICATION.ttlMs + 1;
    await verifier.verify("66.249.66.1", GOOGLEBOT);
    expect(lookups.calls).toHaveLength(4);
  });

  it("refuses a spoofed user agent: a host outside the engine's domain, or one that does not resolve back", async () => {
    const lookups = dns(
      { "1.2.3.4": ["googlebot.com.evil.example"], "5.6.7.8": ["crawl.googlebot.com"] },
      { "googlebot.com.evil.example": ["1.2.3.4"], "crawl.googlebot.com": ["66.249.66.9"] },
    );
    const verifier = createCrawlerVerifier(lookups);
    expect(await verifier.verify("1.2.3.4", GOOGLEBOT)).toBe(false);
    expect(await verifier.verify("5.6.7.8", GOOGLEBOT)).toBe(false);
    expect(await verifier.verify("66.249.66.1", "Mozilla/5.0 Safari")).toBe(false);
    expect(lookups.calls).not.toContain("a googlebot.com.evil.example");
  });

  it("treats a failing or slow lookup as not verified, and keeps the memo bounded", async () => {
    const failing: DnsLookups = { reverse: () => Promise.reject(new Error("ENOTFOUND")), forward: async () => [] };
    expect(await createCrawlerVerifier(failing).verify("9.9.9.9", GOOGLEBOT)).toBe(false);

    vi.useFakeTimers();
    const slow: DnsLookups = { reverse: () => new Promise(() => {}), forward: async () => [] };
    const pending = createCrawlerVerifier(slow).verify("9.9.9.8", GOOGLEBOT);
    await vi.advanceTimersByTimeAsync(CRAWLER_VERIFICATION.waitMs);
    expect(await pending).toBe(false);
    vi.useRealTimers();

    const many = createCrawlerVerifier(dns({}, {}), { limits: { ...CRAWLER_VERIFICATION, maxEntries: 3 } });
    for (let index = 0; index < 10; index++) await many.verify(`10.0.0.${index}`, GOOGLEBOT);
    expect(many.size()).toBe(3);
  });
});

import { describe, expect, it } from "vitest";

import { PROFILE_LISTS, PROFILE_TABS } from "@/domain/user/profile-tabs";

import { CRAWL_DISALLOWED, isIndexedProfileSection, robotsHeaderOf, robotsRules } from "./indexing";

describe("the indexing switch", () => {
  it("marks every page noindex, nofollow while off, and leaves pages to their metadata when on", () => {
    expect(robotsHeaderOf(false)).toBe("noindex, nofollow");
    expect(robotsHeaderOf(true)).toBeNull();
  });

  it("off: robots.txt lets crawlers fetch everything (so they see the noindex header) and names no sitemap", () => {
    expect(robotsRules(false)).toEqual({ rules: { userAgent: "*", allow: "/" } });
  });

  it("on: robots.txt names the sitemap index and blocks API routes, dev pages and per-user pages in every language form", () => {
    const rules = robotsRules(true);
    expect(rules.sitemap).toBe("https://hivebr.app/sitemap.xml");
    const disallow = (Array.isArray(rules.rules) ? rules.rules[0] : rules.rules).disallow;
    expect(disallow).toEqual(CRAWL_DISALLOWED);
    for (const path of ["/api/", "/dev/", "/settings", "/submit", "/search", "/saved", "/notifications", "/wallet", "/?sort=following", "/?sort=for-you"]) {
      expect(CRAWL_DISALLOWED, path).toContain(path);
    }
    for (const path of ["/pt-BR/settings", "/es/search", "/en/saved", "/pt-BR?sort=for-you", "/es/dev/"]) expect(CRAWL_DISALLOWED, path).toContain(path);
    // API routes have no language form; public pages are never blocked (their noindex must stay readable).
    expect(CRAWL_DISALLOWED).not.toContain("/pt-BR/api/");
    for (const path of ["/", "/login", "/snaps", "/videos", "/communities", "/privacy", "/terms"]) expect(CRAWL_DISALLOWED).not.toContain(path);
  });

  it("indexes a profile's Posts and Snaps only", () => {
    const indexed = [...PROFILE_TABS, ...PROFILE_LISTS].filter(isIndexedProfileSection);
    expect(indexed).toEqual(["posts", "snaps"]);
  });
});

import { describe, expect, it } from "vitest";

import { absoluteUrl, HIVE_PATH_REWRITES, localisedPath, localPathOfHiveUrl, PATH_REWRITES, prefixedPath, routePathOf, routes, safeNextPath } from "./routes";

describe("routes", () => {
  it("builds Hive-style post and profile URLs", () => {
    expect(routes.post("erikah", "almost-winter")).toBe("/@erikah/almost-winter");
    expect(routes.user("erikah")).toBe("/@erikah");
    expect(routes.userWallet("erikah")).toBe("/@erikah/wallet");
    expect(routes.userPosts("erikah", "posts")).toBe("/@erikah");
    expect(routes.userPosts("erikah", "blog")).toBe("/@erikah?view=blog");
    expect(routes.userWallet("erikah", "transfers")).toBe("/@erikah/wallet?history=transfers");
    expect(routes.wallet()).toBe("/wallet");
  });

  it("builds the Videos section's views, defaults left out", () => {
    expect(routes.videos()).toBe("/videos");
    expect(routes.videos({ sort: "hot", source: "all" })).toBe("/videos");
    expect(routes.videos({ sort: "new" })).toBe("/videos?sort=new");
    expect(routes.videos({ sort: "new", source: "3speak" })).toBe("/videos?sort=new&source=3speak");
    expect(routes.scopedFeed({ kind: "videos", source: "3speak" }, "hot")).toBe("/videos?source=3speak");
    expect(routes.shorts()).toBe("/videos/shorts");
  });

  it("encodes unsafe characters in segments", () => {
    expect(routes.post("a.b", "weird permlink?x")).toBe("/@a.b/weird%20permlink%3Fx");
    expect(routes.topic("café")).toBe("/t/caf%C3%A9");
    expect(routes.search("cats & dogs")).toBe("/search?q=cats%20%26%20dogs");
  });

  it("gives the default sort the bare home URL", () => {
    expect(routes.postsFeed()).toBe("/");
    expect(routes.postsFeed("hot")).toBe("/");
    expect(routes.postsFeed("new")).toBe("/?sort=new");
    expect(routes.postsFeed("following")).toBe("/?sort=following");
  });

  it("builds community and topic feeds in a sort, and any scope's feed", () => {
    expect(routes.community("hive-1", "hot")).toBe("/c/hive-1");
    expect(routes.community("hive-1", "new")).toBe("/c/hive-1?sort=new");
    expect(routes.topic("travel", "new")).toBe("/t/travel?sort=new");
    expect(routes.scopedFeed({ kind: "all" }, "new")).toBe("/?sort=new");
    expect(routes.scopedFeed({ kind: "community", name: "hive-1" }, "new")).toBe("/c/hive-1?sort=new");
    expect(routes.scopedFeed({ kind: "topic", tag: "travel" })).toBe("/t/travel");
    expect(routes.scopedFeed({ kind: "all" }, "following")).toBe("/?sort=following");
    // A tab the scope does not offer gives its default.
    expect(routes.scopedFeed({ kind: "community", name: "hive-1" }, "following")).toBe("/c/hive-1");
  });

  it("builds directory URLs with a filter and a page, leaving out the defaults", () => {
    expect(routes.communities()).toBe("/communities");
    expect(routes.communities({ query: "photo & art", page: 1 })).toBe("/communities?q=photo+%26+art");
    expect(routes.communities({ query: "", page: 3 })).toBe("/communities?page=3");
  });

  it("builds community, section and stub URLs", () => {
    expect(routes.community("hive-194913")).toBe("/c/hive-194913");
    expect(routes.snaps()).toBe("/snaps");
    expect(routes.search()).toBe("/search");
    expect(routes.login()).toBe("/login");
  });
});

describe("language forms of a path (docs/SEO.md)", () => {
  it("leaves English unprefixed and prefixes the others, query kept", () => {
    expect(localisedPath("/snaps", "en")).toBe("/snaps");
    expect(localisedPath("/snaps", "pt-BR")).toBe("/pt-BR/snaps");
    expect(localisedPath("/", "es")).toBe("/es");
    expect(localisedPath("/?sort=new", "pt-BR")).toBe("/pt-BR?sort=new");
    expect(prefixedPath("/saved", "en")).toBe("/en/saved");
  });

  it("makes absolute URLs on the public origin, and sitemap URLs outside the language rewrite", () => {
    expect(absoluteUrl(routes.post("alice", "a-post"))).toBe("https://hivebr.app/@alice/a-post");
    expect(routes.sitemap("posts-0")).toBe("/sitemaps/sitemap/posts-0.xml");
    // The catch-all English rewrite skips the child sitemaps' segment (a dynamic route would match after it).
    expect(PATH_REWRITES.at(-1)?.source).toMatch(/\|sitemaps\)/);
  });
});

describe("routePathOf", () => {
  it("maps a public path to the route that serves it under the locale, as next.config.ts's rewrites do", () => {
    expect(routePathOf("/", "en")).toBe("/en");
    expect(routePathOf("/snaps", "pt-BR")).toBe("/pt-BR/snaps");
    expect(routePathOf("/c/hive-1", "en")).toBe("/en/c/hive-1");
    expect(routePathOf("/@alice", "en")).toBe("/en/user/alice");
    expect(routePathOf("/@alice/snaps", "pt-BR")).toBe("/pt-BR/user/alice/snaps");
    expect(routePathOf("/@alice/followers", "en")).toBe("/en/user/alice/followers");
    expect(routePathOf("/@alice/a-post", "en")).toBe("/en/post/alice/a-post");
    expect(routePathOf("/@a.b/weird%20permlink%3Fx", "en")).toBe("/en/post/a.b/weird%20permlink%3Fx");
    expect(routePathOf("/t/caf%C3%A9", "en")).toBe("/en/t/caf%C3%A9");
  });

  it("serves a path that names its locale in that locale (the locale passed is the named one)", () => {
    expect(routePathOf("/pt-BR", "pt-BR")).toBe("/pt-BR");
    expect(routePathOf("/pt-BR/@alice", "pt-BR")).toBe("/pt-BR/user/alice");
    expect(routePathOf("/en/snaps", "en")).toBe("/en/snaps");
    expect(routePathOf("/en/user/alice", "en")).toBe("/en/user/alice");
  });

  it("leaves a deeper @ path alone (no route takes it: the page 404s)", () => {
    expect(routePathOf("/@alice/a/b", "en")).toBe("/en/@alice/a/b");
  });
});

describe("localPathOfHiveUrl", () => {
  it("maps posts with and without a category", () => {
    expect(localPathOfHiveUrl("/@erikah/almost-winter")).toBe("/@erikah/almost-winter");
    expect(localPathOfHiveUrl("/hive-194913/@erikah/almost-winter")).toBe("/@erikah/almost-winter");
    expect(localPathOfHiveUrl("/photography/@Erikah/almost-winter")).toBe("/@erikah/almost-winter");
  });

  it("maps a hive.blog comment anchor to the comment's own page", () => {
    expect(localPathOfHiveUrl("/hive-1/@root/post", "#@bob/re-post-123")).toBe("/@bob/re-post-123");
  });

  it("maps profiles and profile tabs", () => {
    expect(localPathOfHiveUrl("/@erikah")).toBe("/@erikah");
    expect(localPathOfHiveUrl("/@erikah/posts")).toBe("/@erikah");
    expect(localPathOfHiveUrl("/@erikah/wallet")).toBe("/@erikah/wallet");
    expect(localPathOfHiveUrl("/@erikah/comments")).toBe("/@erikah/comments");
    expect(localPathOfHiveUrl("/@erikah/threads")).toBe("/@erikah/snaps");
    expect(localPathOfHiveUrl("/@erikah/followers")).toBe("/@erikah/followers");
    expect(localPathOfHiveUrl("/@erikah/replies")).toBe("/@erikah");
    // Hive's blog (posts and reblogs) is the Posts tab's Blog view.
    expect(localPathOfHiveUrl("/@erikah/blog")).toBe("/@erikah?view=blog");
    expect(localPathOfHiveUrl("/@erikah/feed")).toBe("/@erikah");
  });

  it("builds profile tab and list URLs, and rewrites them before posts", () => {
    expect(routes.userTab("erikah", "posts")).toBe("/@erikah");
    expect(routes.userTab("erikah", "likes")).toBe("/@erikah/likes");
    expect(routes.userWallet("erikah")).toBe("/@erikah/wallet");
    expect(routes.userPosts("erikah", "posts")).toBe("/@erikah");
    expect(routes.userPosts("erikah", "blog")).toBe("/@erikah?view=blog");
    expect(routes.userList("erikah", "following")).toBe("/@erikah/following");
    expect(routes.scopedFeed({ kind: "author", name: "erikah" })).toBe("/@erikah");
    expect(HIVE_PATH_REWRITES[0].source).toBe("/@:account/:section(snaps|comments|likes|communities|governance|wallet|followers|following)");
    expect(HIVE_PATH_REWRITES[1].source).toBe("/@:author/:permlink");
  });

  it("maps communities and topics", () => {
    expect(localPathOfHiveUrl("/c/hive-194913")).toBe("/c/hive-194913");
    expect(localPathOfHiveUrl("/c/hive-194913/created")).toBe("/c/hive-194913");
    expect(localPathOfHiveUrl("/created/hive-194913")).toBe("/c/hive-194913");
    expect(localPathOfHiveUrl("/hive-194913")).toBe("/c/hive-194913");
    expect(localPathOfHiveUrl("/trending/Photography")).toBe("/t/photography");
  });

  it("leaves anything else alone", () => {
    expect(localPathOfHiveUrl("/")).toBeNull();
    expect(localPathOfHiveUrl("/faq.html")).toBeNull();
    expect(localPathOfHiveUrl("/@x/post")).toBeNull();
    expect(localPathOfHiveUrl("/@erikah/a/b")).toBeNull();
    expect(localPathOfHiveUrl("/trending/<script>")).toBeNull();
  });

  it("sends to login with a way back, only to a local page", () => {
    expect(routes.login()).toBe("/login");
    expect(routes.login("/@bob/post?x=1")).toBe("/login?next=%2F%40bob%2Fpost%3Fx%3D1");
    expect(routes.login("https://evil.example")).toBe("/login");
    expect(safeNextPath("/c/hive-1")).toBe("/c/hive-1");
    for (const bad of [null, "", "//evil.example", "/\\evil.example", "https://evil.example/x", "/login?next=/x", "javascript:alert(1)"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});

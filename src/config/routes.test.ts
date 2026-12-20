import { describe, expect, it } from "vitest";

import { localPathOfHiveUrl, routes } from "./routes";

describe("routes", () => {
  it("builds Hive-style post and profile URLs", () => {
    expect(routes.post("erikah", "almost-winter")).toBe("/@erikah/almost-winter");
    expect(routes.user("erikah")).toBe("/@erikah");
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
  });

  it("builds community, section and stub URLs", () => {
    expect(routes.community("hive-194913")).toBe("/c/hive-194913");
    expect(routes.snaps()).toBe("/snaps");
    expect(routes.search()).toBe("/search");
    expect(routes.login()).toBe("/login");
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
    expect(localPathOfHiveUrl("/@erikah/wallet")).toBe("/@erikah");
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
});

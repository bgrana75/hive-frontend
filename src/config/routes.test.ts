import { describe, expect, it } from "vitest";

import { routes } from "./routes";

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

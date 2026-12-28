import { describe, expect, it } from "vitest";

import { EXPLORE_ITEMS, FEED_ITEMS, SECTION_ITEMS, TAB_ITEMS } from "./nav-items";

const active = (pathname: string, sort: string | null = null) =>
  FEED_ITEMS.filter((item) => item.matches(pathname, sort)).map((item) => item.label);

describe("the left navigation's feed entries", () => {
  it("highlight Popular on Hot and New, and Following on the Following tab", () => {
    expect(active("/")).toEqual(["nav.popular"]);
    expect(active("/", "new")).toEqual(["nav.popular"]);
    expect(active("/", "trending")).toEqual(["nav.popular"]);
    expect(active("/", "following")).toEqual(["nav.following"]);
    expect(active("/following")).toEqual(["nav.following"]);
  });

  it("highlight For you on the For you tab and on its old address", () => {
    expect(active("/", "for-you")).toEqual(["nav.forYou"]);
    expect(active("/for-you")).toEqual(["nav.forYou"]);
    expect(FEED_ITEMS.find((item) => item.label === "nav.forYou")?.href).toBe("/?sort=for-you");
  });

  it("highlight New users on its tab, whatever the window, and link to its default window", () => {
    expect(active("/", "new-users")).toEqual(["nav.newUsers"]);
    expect(FEED_ITEMS.find((item) => item.label === "nav.newUsers")?.href).toBe("/?sort=new-users");
  });

  it("highlight nothing elsewhere, whatever the sort", () => {
    expect(active("/c/hive-1", "following")).toEqual([]);
    expect(active("/communities")).toEqual([]);
  });

  it("link Following straight to the home tab", () => {
    expect(FEED_ITEMS.find((item) => item.label === "nav.following")?.href).toBe("/?sort=following");
  });
});

describe("the section switch and the phone tab bar", () => {
  const section = (pathname: string) => SECTION_ITEMS.filter((item) => item.matches(pathname)).map((item) => item.section);
  const tab = (pathname: string) => TAB_ITEMS.filter((item) => item.matches(pathname)).map((item) => item.label);

  it("mark Videos on the Videos view and on Shorts, Snaps on the timeline, Posts elsewhere", () => {
    expect(section("/videos")).toEqual(["videos"]);
    expect(section("/videos/shorts")).toEqual(["videos"]);
    expect(section("/snaps")).toEqual(["snaps"]);
    expect(section("/")).toEqual(["posts"]);
    expect(section("/@alice/a-post")).toEqual(["posts"]);
    expect(tab("/videos/shorts")).toEqual(["tabs.videos"]);
  });
});

describe("the left navigation's Governance entry", () => {
  it("links to the witnesses and is current on both governance tabs, nowhere else", () => {
    const governance = EXPLORE_ITEMS.find((item) => item.label === "nav.governance");
    expect(governance?.href).toBe("/witnesses");
    expect(governance?.matches("/witnesses")).toBe(true);
    expect(governance?.matches("/proposals")).toBe(true);
    expect(governance?.matches("/communities")).toBe(false);
    expect(EXPLORE_ITEMS.filter((item) => item.matches("/proposals")).map((item) => item.label)).toEqual(["nav.governance"]);
  });
});

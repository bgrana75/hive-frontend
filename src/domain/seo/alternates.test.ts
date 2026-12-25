import { describe, expect, it } from "vitest";

import { alternatesFor, canonicalPathOf, languageAlternates } from "./alternates";

const ALL = {
  en: "https://hivebr.app/snaps",
  "pt-BR": "https://hivebr.app/pt-BR/snaps",
  es: "https://hivebr.app/es/snaps",
  "x-default": "https://hivebr.app/snaps",
};

describe("canonical and language alternates", () => {
  it("drops every query parameter from a canonical (sorts, filters, views and pages are not pages of their own)", () => {
    expect(canonicalPathOf("/?sort=new")).toBe("/");
    expect(canonicalPathOf("/videos?sort=new&source=3speak")).toBe("/videos");
    expect(canonicalPathOf("/snaps?app=waves&community=hive-1")).toBe("/snaps");
    expect(canonicalPathOf("/@alice?view=blog")).toBe("/@alice");
    expect(canonicalPathOf("/communities?q=art&page=2")).toBe("/communities");
    expect(canonicalPathOf("/c/hive-1")).toBe("/c/hive-1");
  });

  it("lists every language of a landing page, English and x-default on the unprefixed URL", () => {
    expect(languageAlternates("/snaps")).toEqual(ALL);
    expect(languageAlternates("/")).toEqual({
      en: "https://hivebr.app/",
      "pt-BR": "https://hivebr.app/pt-BR",
      es: "https://hivebr.app/es",
      "x-default": "https://hivebr.app/",
    });
  });

  it("makes a landing page canonical to its own language's URL, never to another language's", () => {
    expect(alternatesFor("/snaps", "en", "localised")).toEqual({ canonical: "https://hivebr.app/snaps", languages: ALL });
    expect(alternatesFor("/snaps?app=waves", "pt-BR", "localised")).toEqual({ canonical: "https://hivebr.app/pt-BR/snaps", languages: ALL });
    expect(alternatesFor("/", "es", "localised").canonical).toBe("https://hivebr.app/es");
  });

  it("gives a user-content page one canonical, the unprefixed URL, from every language and no alternates", () => {
    for (const locale of ["en", "pt-BR", "es"] as const) {
      expect(alternatesFor("/@alice/a-post", locale, "content")).toEqual({ canonical: "https://hivebr.app/@alice/a-post" });
    }
    expect(alternatesFor("/c/hive-1?sort=new", "pt-BR", "content")).toEqual({ canonical: "https://hivebr.app/c/hive-1" });
  });
});

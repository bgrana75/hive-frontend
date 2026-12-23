import { describe, expect, it } from "vitest";

import { SITE } from "@/config/site";
import { THEME_COLOURS } from "@/config/theme-colours";

import { APP_START, manifestUrl, MANIFEST_SHORTCUTS, webManifest } from "./manifest";
import { offlinePage } from "./offline-page";

const text = { description: "A description", shortcuts: { posts: "Posts", snaps: "Snaps", create: "Create post", notifications: "Notifications" } };

describe("the web app manifest", () => {
  const manifest = webManifest("pt-BR", text);

  it("is installable: name, standalone display, start URL, a 192 and a 512 icon and a maskable one", () => {
    expect(manifest).toMatchObject({ name: SITE.name, short_name: SITE.name, display: "standalone", start_url: "/", scope: "/", id: "/", lang: "pt-BR" });
    expect(manifest.icons).toEqual([
      { src: "/app-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });

  it("is the same app in every language: one id, start URL and scope, the unprefixed home", () => {
    const english = webManifest("en", text);
    for (const key of Object.keys(APP_START) as (keyof typeof APP_START)[]) expect(english[key]).toBe(manifest[key]);
    expect(manifestUrl("pt-BR")).toBe("/pt-BR/manifest.webmanifest");
  });

  it("takes its colours from the theme tokens (Night, the default)", () => {
    expect(manifest.theme_color).toBe(THEME_COLOURS.night.card);
    expect(manifest.background_color).toBe(THEME_COLOURS.night.background);
  });

  it("has the four shortcuts with the given names and site URLs", () => {
    expect(manifest.shortcuts?.map(({ name, url }) => [name, url])).toEqual([
      ["Posts", "/"],
      ["Snaps", "/snaps"],
      ["Create post", "/submit"],
      ["Notifications", "/notifications"],
    ]);
    expect(MANIFEST_SHORTCUTS).toHaveLength(4);
  });
});

describe("the offline page", () => {
  it("is a self-contained document in the reader's language, with no external resource", () => {
    const html = offlinePage({ locale: "pt-BR", title: "Você está <offline>", body: "Sem rede", retry: "Tentar", barColours: { night: "n", light: "l" } });
    expect(html).toContain('<html lang="pt-BR"');
    expect(html).toContain("Você está &lt;offline&gt;");
    expect(html).not.toMatch(/<link|src=|https?:\/\//);
    expect(html).toContain(THEME_COLOURS.light.background);
  });
});

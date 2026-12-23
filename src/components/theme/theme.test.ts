// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { THEME_BAR_COLOUR, THEME_COLOURS } from "@/config/theme-colours";

import { applyThemeColorMeta, DEFAULT_THEME, isTheme, readStoredTheme, THEME_ATTRIBUTE, THEME_COLOR_META, THEME_STORAGE_KEY, themeScript } from "./theme";
import { themeTokensOf } from "./theme-tokens";

const BARS = { night: "night-bar", light: "light-bar" } as const;

function runHeadScript() {
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  new Function(themeScript(BARS))();
  return document.documentElement.getAttribute(THEME_ATTRIBUTE);
}

function themeColorMeta() {
  return document.querySelector(`meta[name="${THEME_COLOR_META}"]`)?.getAttribute("content");
}

describe("theme", () => {
  afterEach(() => {
    window.localStorage.clear();
    document.head.innerHTML = "";
  });

  it("defaults to Night on a first visit", () => {
    expect(DEFAULT_THEME).toBe("night");
    expect(runHeadScript()).toBe("night");
    expect(readStoredTheme()).toBe("night");
  });

  it("applies a remembered choice before paint", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    expect(runHeadScript()).toBe("light");
    expect(readStoredTheme()).toBe("light");
  });

  it("ignores unknown stored values", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "solarized");
    expect(runHeadScript()).toBe("night");
    expect(readStoredTheme()).toBe("night");
    expect(isTheme("solarized")).toBe(false);
  });

  it("gives the theme-color meta the applied theme's bar colour, before paint and on a switch", () => {
    document.head.innerHTML = `<meta name="${THEME_COLOR_META}" content="${BARS.night}">`;
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    runHeadScript();
    expect(themeColorMeta()).toBe(BARS.light);
    applyThemeColorMeta("night", BARS);
    expect(themeColorMeta()).toBe(BARS.night);
  });
});

describe("theme colours outside CSS", () => {
  it("are read from globals.css, both themes, as hex (the bar is the card surface)", () => {
    const fromCss = themeTokensOf(readFileSync("src/app/globals.css", "utf8"));
    expect(THEME_COLOURS.night).toEqual(fromCss.night);
    expect(THEME_COLOURS.light).toEqual(fromCss.light);
    expect(THEME_BAR_COLOUR).toEqual({ night: fromCss.night?.card, light: fromCss.light?.card });
    expect(THEME_COLOURS.night.background).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("refuses a theme that lacks a token, so a changed stylesheet fails the build", () => {
    expect(() => themeTokensOf('[data-theme="x"] { --background: #000000; }')).toThrow(/card/);
    expect(themeTokensOf("body { color: red; }")).toEqual({});
  });
});

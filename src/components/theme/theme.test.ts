// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_THEME, isTheme, readStoredTheme, THEME_ATTRIBUTE, THEME_SCRIPT, THEME_STORAGE_KEY } from "./theme";

function runHeadScript() {
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  new Function(THEME_SCRIPT)();
  return document.documentElement.getAttribute(THEME_ATTRIBUTE);
}

describe("theme", () => {
  afterEach(() => window.localStorage.clear());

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
});

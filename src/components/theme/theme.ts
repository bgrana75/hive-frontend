/**
 * The themes the app ships. A theme is only a set of CSS variables (src/app/globals.css);
 * this module knows their names, the default and where the user's choice is stored.
 */
export const THEMES = ["night", "light"] as const;
export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = "night";
export const THEME_STORAGE_KEY = "theme";
export const THEME_ATTRIBUTE = "data-theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/** The `<meta name>` whose colour follows the theme (the browser and status bar chrome). */
export const THEME_COLOR_META = "theme-color";

/**
 * Runs in <head> before the first paint: applies the stored theme, or the default, and gives the
 * theme-color meta that theme's bar colour (`barColours`, from src/config/theme-colours.ts). Kept in
 * sync with `readStoredTheme` below (same key, same validation) and `applyThemeColorMeta`.
 */
export function themeScript(barColours: Record<Theme, string>): string {
  return `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(${JSON.stringify(
    THEMES,
  )}.indexOf(t)<0)t=${JSON.stringify(DEFAULT_THEME)};document.documentElement.setAttribute(${JSON.stringify(
    THEME_ATTRIBUTE,
  )},t);var m=document.querySelector('meta[name="${THEME_COLOR_META}"]');if(m)m.setAttribute("content",${JSON.stringify(
    barColours,
  )}[t])}catch(e){}})()`;
}

/** Points the theme-color meta at `theme`'s bar colour (a switch after load). Browser only. */
export function applyThemeColorMeta(theme: Theme, barColours: Record<Theme, string>) {
  document.querySelector(`meta[name="${THEME_COLOR_META}"]`)?.setAttribute("content", barColours[theme]);
}

/** The stored choice, or the default. Browser only. */
export function readStoredTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

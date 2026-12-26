/**
 * Reads theme token values out of the global stylesheet's text (src/app/globals.css), so places
 * that cannot use CSS variables (the web app manifest, generated icons, the browser's theme-color,
 * the offline page) take the SAME values the stylesheet defines. globals.css stays the one place a
 * colour lives (CLAUDE.md §5): next.config.ts parses it once per build and hands the result to the
 * app as `THEME_COLOURS` (read by src/config/theme-colours.ts).
 *
 * Pure and dependency-free: next.config.ts imports this file before path aliases exist.
 */

/** The tokens the non-CSS places need. */
export const EXPORTED_TOKENS = ["background", "card", "foreground", "muted-foreground", "border", "like", "brand"] as const;
export type ExportedToken = (typeof EXPORTED_TOKENS)[number];
export type TokenValues = Record<ExportedToken, string>;

const BLOCK = /((?:[^{}]*?\[data-theme="[a-z-]+"\][^{}]*?))\{([^{}]*)\}/g;
const THEME_NAME = /\[data-theme="([a-z-]+)"\]/g;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Every `[data-theme="…"]` block's exported tokens, by theme name. Only six-digit hex values are
 * accepted (what manifests and theme-color metas need); a theme missing one is an error, so a
 * changed stylesheet fails the build instead of shipping a wrong colour.
 */
export function themeTokensOf(css: string): Record<string, TokenValues> {
  const themes: Record<string, TokenValues> = {};
  for (const [, selector = "", body = ""] of css.matchAll(BLOCK)) {
    const names = [...selector.matchAll(THEME_NAME)].map((match) => match[1] ?? "");
    const values: Partial<TokenValues> = {};
    for (const token of EXPORTED_TOKENS) {
      const found = new RegExp(`--${token}:\\s*([^;]+);`).exec(body)?.[1]?.trim();
      if (found !== undefined) values[token] = found.toLowerCase();
    }
    for (const name of names) {
      const missing = EXPORTED_TOKENS.filter((token) => !HEX.test(values[token] ?? ""));
      if (missing.length) throw new Error(`Theme "${name}" in globals.css lacks a 6-digit hex value for: ${missing.join(", ")}`);
      themes[name] = values as TokenValues;
    }
  }
  return themes;
}

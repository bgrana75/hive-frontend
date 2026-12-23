import { THEMES, type Theme } from "@/components/theme/theme";
import type { TokenValues } from "@/components/theme/theme-tokens";

/**
 * The theme token values for places that cannot use CSS variables: the web app manifest, the
 * generated icons, the browser's theme-color and the offline page. NOT a second copy of the
 * colours: next.config.ts reads them out of src/app/globals.css at build time
 * (`themeTokensOf`) and inlines them here as `THEME_COLOURS`, on the server and in the browser
 * alike. Change a colour in globals.css; nothing here.
 */
function readThemeColours(): Record<Theme, TokenValues> {
  // Literal `process.env.THEME_COLOURS`: Next.js replaces exactly this expression at build time.
  const raw = process.env.THEME_COLOURS;
  if (!raw) throw new Error("THEME_COLOURS is missing: it is set by next.config.ts (and vitest.config.mts) from globals.css.");
  const parsed = JSON.parse(raw) as Record<string, TokenValues>;
  for (const theme of THEMES) if (!parsed[theme]) throw new Error(`THEME_COLOURS lacks the "${theme}" theme.`);
  return parsed as Record<Theme, TokenValues>;
}

export const THEME_COLOURS = readThemeColours();

/**
 * The browser chrome colour per theme (theme-color meta, manifest `theme_color`): the top bar's
 * surface, so the status bar and the app's own bar read as one.
 */
export const THEME_BAR_COLOUR: Record<Theme, string> = Object.fromEntries(THEMES.map((theme) => [theme, THEME_COLOURS[theme].card])) as Record<
  Theme,
  string
>;

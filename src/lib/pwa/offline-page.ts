import { brandMarkSvg } from "@/components/brand/brand-mark";
import { DEFAULT_THEME, THEME_ATTRIBUTE, THEME_COLOR_META, THEMES, themeScript, type Theme } from "@/components/theme/theme";
import { SITE } from "@/config/site";
import { THEME_COLOURS } from "@/config/theme-colours";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);

/** One theme's colours as the CSS variables the page below uses. */
function themeRule(theme: Theme): string {
  const colours = THEME_COLOURS[theme];
  const selector = theme === DEFAULT_THEME ? `:root,[${THEME_ATTRIBUTE}="${theme}"]` : `[${THEME_ATTRIBUTE}="${theme}"]`;
  return `${selector}{--bg:${colours.background};--card:${colours.card};--fg:${colours.foreground};--muted:${colours["muted-foreground"]};--border:${colours.border};--brand:${colours.brand}}`;
}

/**
 * The offline page's style and its script (Try again, and a reload when the connection comes back):
 * fixed texts, so the Content-Security-Policy allows them by hash (src/components/shell/document-scripts.ts).
 */
export const OFFLINE_PAGE_STYLE = [
  ...THEMES.map(themeRule),
  "*{box-sizing:border-box}",
  "html,body{height:100%;margin:0}",
  "body{display:flex;align-items:center;justify-content:center;padding:max(1.5rem,env(safe-area-inset-top)) 1.5rem max(1.5rem,env(safe-area-inset-bottom));background:var(--bg);color:var(--fg);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif}",
  "main{width:100%;max-width:24rem;padding:1.5rem;border:1px solid var(--border);border-radius:14px;background:var(--card)}",
  ".site{display:flex;align-items:center;gap:.5rem;margin:0 0 1rem;font-weight:800;font-size:1.125rem;letter-spacing:-.02em}",
  ".site svg{color:var(--brand)}",
  "h1{margin:0 0 .5rem;font-size:1.25rem;line-height:1.3}",
  "p{margin:0 0 1.25rem;color:var(--muted);font-size:.9375rem}",
  "button{height:2.5rem;padding:0 1.25rem;border:0;border-radius:999px;background:var(--fg);color:var(--bg);font:inherit;font-size:.875rem;font-weight:600;cursor:pointer}",
  "button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}",
].join("");

export const OFFLINE_PAGE_SCRIPT = 'document.querySelector("button").addEventListener("click",function(){location.reload()});addEventListener("online",function(){location.reload()})';

/**
 * The offline page's HTML (docs/PWA.md §3): the site name, a title, one sentence and Try again, on a
 * card in the reader's theme (the same head script as the app, so a Light reader gets Light). It
 * needs nothing from the network: inline style, the system font, two tiny inline scripts. It also
 * reloads by itself when the connection comes back.
 */
export function offlinePage(input: { locale: string; title: string; body: string; retry: string; barColours: Record<Theme, string> }): string {
  const { locale, title, body, retry, barColours } = input;
  return `<!doctype html>
<html lang="${escapeHtml(locale)}" ${THEME_ATTRIBUTE}="${DEFAULT_THEME}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="${THEME_COLOR_META}" content="${barColours[DEFAULT_THEME]}">
<title>${escapeHtml(title)} · ${escapeHtml(SITE.name)}</title>
<script>${themeScript(barColours)}</script>
<style>${OFFLINE_PAGE_STYLE}</style>
</head>
<body>
<main>
<p class="site">${brandMarkSvg("currentColor", 24)}${escapeHtml(SITE.name)}</p>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(body)}</p>
<button type="button">${escapeHtml(retry)}</button>
</main>
<script>${OFFLINE_PAGE_SCRIPT}</script>
</body>
</html>
`;
}

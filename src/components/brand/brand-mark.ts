/**
 * THE HiveBR mark (docs/UI_DESIGN.md "Identity", owner delegated the choice, 2026-12-26): the
 * "talking heart", a heart whose point is swept to the lower left into a speech bubble's tail. The
 * like is the product's idea and the conversation is what it is for; no bee, no hexagon, no Hive logo.
 *
 * The geometry lives here and nowhere else; every drawing of the mark reads it:
 * - `BrandMarkIcon` (src/components/ui/icons.tsx, the one place inline <svg> is allowed) for the UI,
 *   in `currentColor` or the brand token;
 * - `brandMarkSvg` below for places that need an SVG document (the generated icons in app-icon.tsx,
 *   the offline page), with a colour from THEME_COLOURS.
 *
 * One closed path on a 32-unit grid, no strokes or holes, so it stays one solid shape in one colour
 * and still reads as a heart at 16 px.
 */
export const BRAND_MARK = {
  viewBox: "0 0 32 32",
  size: 32,
  path: "M5.5 29C6.2 26.5 6 24.5 5.2 22.6C3.8 19.5 3 16 3 12.5C3 7.6 6.6 4 10.6 4C13 4 14.9 5.2 16 7C17.1 5.2 19 4 21.4 4C25.4 4 29 7.6 29 12.5C29 20.5 20 26.5 12.5 27.6C10 28 7.6 28.5 5.5 29Z",
} as const;

/**
 * The mark as SVG markup in one colour (a 6-digit hex from THEME_COLOURS, or "currentColor"), for
 * inlining in an HTML page (the offline page). Decorative: the text beside it names the site.
 */
export function brandMarkSvg(colour: string, size: number = BRAND_MARK.size): string {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="${BRAND_MARK.viewBox}"><path fill="${colour}" d="${BRAND_MARK.path}"/></svg>`;
}

/** The mark as a standalone SVG document in a data URL (an <img> source for next/og, which draws the generated icons). */
export function brandMarkDataUrl(colour: string, size?: number): string {
  return `data:image/svg+xml;base64,${btoa(brandMarkSvg(colour, size).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '))}`;
}

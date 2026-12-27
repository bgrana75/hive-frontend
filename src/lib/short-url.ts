/** Characters a shortened link shows at most, the ellipsis included (X shows about the same). */
export const SHORT_URL_LENGTH = 32;

/**
 * A URL as a link's display text, the way X writes it: no scheme, no "www.", no lone trailing
 * slash, then host and the start of the path, cut with "…" past `max` characters. Only for a link
 * whose text IS its URL; the href stays whole (and the full URL goes in its title).
 */
export function shortUrlText(href: string, max: number = SHORT_URL_LENGTH): string {
  let text = href.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  if (/^[^/?#]+\/$/.test(text)) text = text.slice(0, -1);
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1))}…`;
}

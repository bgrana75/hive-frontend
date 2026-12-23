/**
 * Which link clicks the installed app sends to the system browser (`StandaloneLinks`): web links to
 * another origin that would otherwise open in the same window. Pure, tested in
 * `standalone-links-rule.test.ts`. Returns the URL to open, or null to leave the click alone.
 */
export function externalLinkTarget(href: string, target: string, download: boolean, origin: string): string | null {
  if (download || (target !== "" && target !== "_self")) return null;
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.origin === origin ? null : url.href;
}

import { base58 } from "@/lib/base58";

/**
 * Images on Hive are user-supplied URLs from anywhere. They are never loaded from their own host:
 * every image goes through the Hive image proxy (images.hive.blog), which resizes, caches and
 * strips them, and keeps visitors' addresses away from arbitrary hosts. This module is the one
 * place those URLs are built. Pure; runs on the server and in the browser.
 *
 * URL formats (checked 2026-12-19):
 * - content image: `/p/<base58 of the source URL>?format=match&mode=fit&width=<px>`. The older
 *   `/<w>x<h>/<source URL>` form answers with a 301 to this one, so we skip the extra hop.
 * - avatar: `/u/<account>/avatar/<small|medium|large>` (64, 128, 512 px), a 302 to the proxied
 *   profile picture; 404 for an unknown account (the Avatar component then shows initials).
 * Bodies often hold the older form already (`https://images.hive.blog/0x0/<source>`): the source
 * inside it is unwrapped and proxied once, never proxied through the proxy.
 */
export const IMAGE_PROXY_ORIGIN = "https://images.hive.blog";

const MAX_SOURCE_URL_LENGTH = 1_000;
/** The older sized proxy form: `https://images.hive.blog/<w>x<h>/<source URL>`. */
const LEGACY_PROXY_URL = /^https?:\/\/images\.hive\.blog\/\d+x\d+\/(https?:\/\/.+)$/i;

/** Proxied content image without a size; `sizedImageUrl` adds the width. Null for a non-http(s) or malformed source. */
export function proxiedImageUrl(source: string): string | null {
  const trimmed = source.trim();
  if (trimmed.length > MAX_SOURCE_URL_LENGTH) return null;
  const legacy = LEGACY_PROXY_URL.exec(trimmed);
  if (legacy) return proxiedImageUrl(legacy[1]);
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // Already proxied (some apps store proxy URLs): keep the original path, drop any old size.
  if (url.origin === IMAGE_PROXY_ORIGIN && url.pathname.startsWith("/p/")) {
    return `${IMAGE_PROXY_ORIGIN}${url.pathname}?format=match&mode=fit`;
  }
  return `${IMAGE_PROXY_ORIGIN}/p/${base58(url.href)}?format=match&mode=fit`;
}

/** A proxied image URL at `width` CSS pixels × density. Other URLs (avatars, local files) pass through. */
export function sizedImageUrl(src: string, width: number): string {
  if (!src.startsWith(`${IMAGE_PROXY_ORIGIN}/p/`)) return src;
  const url = new URL(src);
  url.searchParams.set("width", String(Math.max(1, Math.round(width))));
  return url.href;
}

export type AvatarSize = "small" | "medium" | "large";

/** Profile picture of a Hive account (users and communities alike, both are accounts). */
export function avatarUrl(account: string, size: AvatarSize = "small"): string {
  return `${IMAGE_PROXY_ORIGIN}/u/${encodeURIComponent(account)}/avatar/${size}`;
}

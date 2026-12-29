import { proxiedImageUrl } from "@/domain/media/media";

import type { PostVideo } from "./post";

// Its own module, not post.ts: next.config loads post.ts (through routes.ts) without the @/ alias.

/** Pictures a card's gallery holds at most (the mirror stores MAX_IMAGES, the same ten). */
export const CARD_GALLERY_MAX = 10;

/**
 * A card's gallery (`PostSummary.images`) from the item's stored pictures (cover first,
 * `contentImages`): each through the image proxy (one that cannot be proxied is dropped), at most
 * CARD_GALLERY_MAX; undefined when fewer than two remain or when the card shows a video.
 */
export function cardGalleryOf(images: readonly string[] | null | undefined, video: PostVideo | null): string[] | undefined {
  if (!images || video !== null) return undefined;
  const proxied = [...new Set(images.map(proxiedImageUrl).filter((url): url is string => url !== null))].slice(0, CARD_GALLERY_MAX);
  return proxied.length > 1 ? proxied : undefined;
}

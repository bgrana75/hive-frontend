import { embedOf } from "@/domain/content/embed";

import type { PostVideo } from "./post";

// Its own module, not post.ts: next.config loads post.ts (through routes.ts) without the @/ alias.

/**
 * The card video of a stored `content.video_embed` (`leadVideoOf`), checked again by the renderer's
 * one detection (`embedOf`), and its own still (YouTube's), at its source: the mapper proxies it.
 * Null for "" (no video), null (not derived yet) or a URL that is no longer one we play.
 */
export function postVideoOf(stored: string | null): { video: PostVideo; still: string | null } | null {
  const embed = stored ? embedOf(stored, { embedded: true }) : null;
  if (!embed) return null;
  const { provider, id, url, name, thumbnail } = embed;
  return { video: { provider, id, url, name }, still: thumbnail };
}

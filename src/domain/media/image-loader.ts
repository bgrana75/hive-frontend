import type { ImageLoaderProps } from "next/image";

import { sizedImageUrl } from "./media";

/**
 * The `next/image` loader for the whole app (`images.loaderFile` in next.config.ts). Images are
 * resized by the Hive image proxy, not by our server: Next.js's built-in optimizer would fetch
 * and re-encode arbitrary user-supplied URLs on our small shared server, and `remotePatterns`
 * cannot list "anywhere". `src` is already a proxy URL from `proxiedImageUrl`; this only picks the
 * width for each srcset entry.
 */
export default function hiveImageLoader({ src, width }: ImageLoaderProps): string {
  return sizedImageUrl(src, width);
}

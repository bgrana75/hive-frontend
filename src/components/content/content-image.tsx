import Image from "next/image";

export type ContentImageProps = {
  /** A proxied image URL (a DTO's `thumbnailUrl`); the app's image loader sizes it. */
  src: string;
  alt: string;
  /** The `sizes` hint for the browser's srcset choice. Defaults to the feed column. */
  sizes?: string;
  /** Load at once instead of lazily: only for an image likely above the fold (the first card). */
  eager?: boolean;
};

/**
 * A picture from user content (post thumbnail, later snap images) in a fixed-height frame:
 * 200px on phones, 260px from `sm` up (the mock-ups), cropped to fill, so nothing shifts while it
 * loads. Lazy-loaded through next/image, which builds the srcset with the Hive proxy loader.
 */
export function ContentImage({ src, alt, sizes = "(max-width: 640px) 100vw, 724px", eager = false }: ContentImageProps) {
  return (
    <div data-slot="content-image" className="relative h-50 overflow-hidden rounded-lg bg-muted sm:h-65">
      <Image src={src} alt={alt} fill sizes={sizes} loading={eager ? "eager" : "lazy"} className="object-cover" />
    </div>
  );
}

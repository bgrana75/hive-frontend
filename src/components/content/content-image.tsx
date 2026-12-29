import Image from "next/image";

export type ContentImageProps = {
  /** A proxied image URL (a DTO's `thumbnailUrl`); the app's image loader sizes it. Null: the empty frame (a gallery's picture not loaded yet). */
  src: string | null;
  alt: string;
  /** The `sizes` hint for the browser's srcset choice. Defaults to the feed column. */
  sizes?: string;
  /** Load at once instead of lazily: only for an image likely above the fold (the first card). */
  eager?: boolean;
  /**
   * feed (default): the card's picture, full width. thumb: the compact row's small picture (80×60 on
   * phones, 96×72 from `sm`), with its own `sizes` so the browser fetches a small file.
   */
  frame?: "feed" | "thumb";
};

const FRAMES = {
  feed: { slot: "content-image", box: "h-50 w-full sm:h-65", sizes: "(max-width: 640px) 100vw, 724px" },
  thumb: { slot: "content-thumb", box: "h-15 w-20 sm:h-18 sm:w-24", sizes: "96px" },
} as const;

/**
 * A picture from user content (post thumbnail, later snap images) in a fixed frame: 200px high on
 * phones, 260px from `sm` up (the mock-ups), or the compact row's thumbnail; cropped to fill, so
 * nothing shifts while it loads. Lazy-loaded through next/image, which builds the srcset with the Hive proxy loader.
 */
export function ContentImage({ src, alt, sizes, eager = false, frame = "feed" }: ContentImageProps) {
  const look = FRAMES[frame];
  return (
    <div data-slot={look.slot} className={`relative shrink-0 overflow-hidden rounded-lg bg-muted ${look.box}`}>
      {src === null ? null : <Image src={src} alt={alt} fill sizes={sizes ?? look.sizes} loading={eager ? "eager" : "lazy"} className="object-cover" />}
    </div>
  );
}

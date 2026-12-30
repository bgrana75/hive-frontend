"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";

import { ContentImage } from "./content-image";
import { PictureLink } from "./picture-link";

export type ImageCarouselProps = {
  /** Proxied picture URLs (a DTO's `images`), the cover first; two or more. */
  images: readonly string[];
  /** The pictures' alternative text (the post's). */
  alt: string;
  /** Load the first picture at once (a card above the fold). */
  eager?: boolean;
  /** Told the 1-based number of each picture shown (for the reading signal); called on every move. */
  onShow?: (picture: number) => void;
  /** The post the pictures open (`PictureLink` on each); without it the pictures are not links. */
  href?: string;
  /** Called as a mouse click on a picture opens the post (see PictureLink). */
  onOpen?: () => void;
};

/** A horizontal move of at least this many pixels, mostly sideways, is a swipe. */
const SWIPE_MIN_PX = 40;
/** Sideways travel before a touch is taken as a swipe (and the pictures follow the finger). */
const DRAG_START_PX = 8;

/** Which picture to show after a move of `step`, kept within the gallery. */
export const stepWithin = (index: number, step: number, count: number): number => Math.min(count - 1, Math.max(0, index + step));

/**
 * A feed card's pictures, one at a time, in ContentImage's fixed frame (the card never changes
 * height): arrow buttons over the picture (shown on hover and keyboard focus, always but dimmer on
 * touch screens), a swipe on touch, the arrow keys when it has focus, and a "2 / 7" position. Only
 * the shown picture and the next load; one further loads as each is reached, and a loaded picture
 * stays. With `href`, each picture is a `PictureLink` to the post (a click or a single tap opens it);
 * the arrows are buttons beside the pictures, so they never open it, and a swipe is not a tap (it
 * opens nothing, and a double tap around them still likes). No horizontal overflow: the row
 * of pictures is clipped by the frame.
 */
export function ImageCarousel({ images, alt, eager = false, onShow, href, onOpen }: ImageCarouselProps) {
  const t = useTranslations("Content.gallery");
  const [index, setIndex] = useState(0);
  // Pictures 0..loaded are mounted: the shown one and the next.
  const [loaded, setLoaded] = useState(1);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const count = images.length;

  const go = (step: number) => {
    const next = stepWithin(index, step, count);
    if (next === index) return;
    setIndex(next);
    setLoaded((current) => Math.max(current, next + 1));
    onShow?.(next + 1);
    // The arrow just pressed may hide at an end: keep the focus in the gallery.
    if ((next === 0 || next === count - 1) && region.current?.contains(document.activeElement) && document.activeElement !== region.current) {
      region.current.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    go(event.key === "ArrowLeft" ? -1 : 1);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    start.current = { x: event.clientX, y: event.clientY, dragging: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.dragging && Math.abs(dx) > DRAG_START_PX && Math.abs(dx) > Math.abs(dy)) from.dragging = true;
    // Past an end the pictures move a third as far: there is nothing more that way.
    if (from.dragging) setDrag((index === 0 && dx > 0) || (index === count - 1 && dx < 0) ? dx / 3 : dx);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    start.current = null;
    setDrag(null);
    if (!from?.dragging) return;
    const dx = event.clientX - from.x;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(event.clientY - from.y)) go(dx < 0 ? 1 : -1);
  };
  const onPointerCancel = () => {
    start.current = null;
    setDrag(null);
  };

  const picture = (src: string, slide: number) => <ContentImage src={slide <= loaded ? src : null} alt={alt} eager={eager && slide === 0} />;

  const arrow = "absolute top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover/gallery:opacity-100 group-focus-within/gallery:opacity-100 pointer-coarse:opacity-85";

  return (
    <div
      ref={region}
      role="region"
      aria-roledescription="carousel"
      aria-label={t("label")}
      tabIndex={0}
      onKeyDown={onKeyDown}
      data-slot="image-carousel"
      className="group/gallery focus-ring relative overflow-hidden rounded-lg"
    >
      <div
        className={`flex touch-pan-y ${drag === null ? "transition-transform duration-300 ease-out motion-reduce:transition-none" : ""}`}
        style={{ transform: `translateX(calc(${-index * 100}% + ${drag ?? 0}px))` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {images.map((src, slide) => (
          <div
            key={src}
            role="group"
            aria-roledescription="slide"
            aria-label={t("slide", { current: slide + 1, total: count })}
            aria-hidden={slide !== index || undefined}
            inert={slide !== index}
            className="w-full shrink-0"
          >
            {href ? (
              <PictureLink href={href} onOpen={onOpen}>
                {picture(src, slide)}
              </PictureLink>
            ) : (
              picture(src, slide)
            )}
          </div>
        ))}
      </div>
      {index > 0 ? (
        <span className={`${arrow} left-2`}>
          <Button variant="secondary" size="icon-overlay" label={t("previous")} onClick={() => go(-1)}>
            <ChevronLeftIcon aria-hidden />
          </Button>
        </span>
      ) : null}
      {index < count - 1 ? (
        <span className={`${arrow} right-2`}>
          <Button variant="secondary" size="icon-overlay" label={t("next")} onClick={() => go(1)}>
            <ChevronRightIcon aria-hidden />
          </Button>
        </span>
      ) : null}
      <span
        aria-live="polite"
        data-slot="image-carousel-position"
        className="pointer-events-none absolute top-2 right-2 rounded-full bg-background/80 px-2 py-0.5 text-xs font-semibold text-foreground tabular-nums"
      >
        {t("position", { current: index + 1, total: count })}
      </span>
    </div>
  );
}

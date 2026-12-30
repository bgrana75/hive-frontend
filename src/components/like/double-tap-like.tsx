"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { LikeIcon } from "@/components/ui/icons";
import type { LikeTarget } from "@/domain/like/like";
import { DOUBLE_TAP, isTap, isTapPointer, pictureTap, registerTap, type TapPoint } from "@/lib/double-tap";
import { KEYFRAMES, MOTION, play } from "@/lib/motion";

import { useLike } from "./like-provider";

/**
 * Where on the surface a double tap likes:
 * - anywhere: the whole surface (a card's picture, a snap's text and pictures), except what a single
 *   tap already uses (links, buttons, video facades and players);
 * - lead-image: only the surface's first picture, when it is not a link (a post page's lead image).
 */
export type DoubleTapSurface = "anywhere" | "lead-image";

/** What a single tap already does something with: a double tap there is left alone. */
const SINGLE_TAP_TARGETS = "a, button, input, textarea, select, label, video, iframe, [role='button'], [data-embed], .hc-video-frame";

/**
 * A picture that opens its post (`PictureLink`): a link, but its single tap is the recogniser's
 * (`pictureTap`: open after the double-tap window, or like on a double tap).
 */
export const PICTURE_LINK = "[data-picture-link]";

/** Does a double tap on `target` (inside `surface`) like? Pure over the DOM. */
export function acceptsDoubleTap(target: EventTarget | null, surface: Element, mode: DoubleTapSurface): boolean {
  if (!(target instanceof Element) || !surface.contains(target)) return false;
  const used = target.closest(SINGLE_TAP_TARGETS);
  if (used && surface.contains(used) && !used.matches(PICTURE_LINK)) return false;
  if (mode === "lead-image") return target instanceof HTMLImageElement && surface.querySelector("img") === target;
  return true;
}

type Heart = { id: number; x: number; y: number };

/**
 * Double tap to like (touch only; docs/UI_DESIGN.md "Interactions"): wraps a surface where a single
 * tap does nothing or something harmless, so the first tap is never held back and navigation keeps
 * its speed. A double tap only ever likes (never unlikes) through the one like store, so the heart in
 * the action row moves as if pressed, and shows a large heart at the tap's point. Logged out, it opens
 * the login dialog like the heart does (`requireLogin`) and likes after login. A finger or a pen
 * (`isTapPointer`); the mouse is left alone (a double click selects text); `touch-action: manipulation`
 * keeps the browser's own double-tap zoom out of the way, scrolling and pinching unchanged.
 *
 * `onPictureTap`: the surface holds a picture that opens its post (`PictureLink`). A tap on it waits
 * DOUBLE_TAP.maxGapMs: a second tap inside that window likes and does not open; otherwise
 * `onPictureTap` opens the post (`pictureTap`). A press that is not a tap (a swipe, a scroll, a long
 * press) cancels a waiting open.
 */
export function DoubleTapLike({
  target,
  count,
  surface = "anywhere",
  onPictureTap,
  className = "",
  children,
}: {
  target: LikeTarget;
  /** The rendered like count (as the item's heart registers it). */
  count: number;
  surface?: DoubleTapSurface;
  /** Opens the post after a single tap on its picture (`PictureLink` inside the surface). */
  onPictureTap?: () => void;
  /** Placement only. */
  className?: string;
  children: ReactNode;
}) {
  const requireLogin = useRequireLogin();
  const session = useSession();
  const like = useLike(target, count);
  const down = useRef<TapPoint | null>(null);
  const previous = useRef<TapPoint | null>(null);
  const nextId = useRef(0);
  const [hearts, setHearts] = useState<Heart[]>([]);
  const opening = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelOpening = () => {
    if (opening.current !== null) clearTimeout(opening.current);
    opening.current = null;
  };
  useEffect(() => cancelOpening, []);

  const likeAt = (up: TapPoint) => {
    requireLogin("like", (sender) => like.like(sender))();
    if (session) {
      const id = nextId.current++;
      setHearts((shown) => [...shown, { id, x: up.x, y: up.y }]);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!isTapPointer(event.pointerType) || !event.isPrimary) return;
    down.current = { x: event.clientX, y: event.clientY, t: event.timeStamp };
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = down.current;
    down.current = null;
    if (!isTapPointer(event.pointerType) || !start) return;
    const up = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    if (!isTap(start, up) || !acceptsDoubleTap(event.target, event.currentTarget, surface)) {
      previous.current = null;
      cancelOpening();
      return;
    }
    const onPicture = onPictureTap !== undefined && event.target instanceof Element && event.target.closest(PICTURE_LINK) !== null;
    if (onPicture) {
      const result = pictureTap(previous.current, up);
      previous.current = result.previous;
      cancelOpening();
      if (result.action === "like") likeAt(up);
      else opening.current = setTimeout(() => {
        opening.current = null;
        onPictureTap();
      }, DOUBLE_TAP.maxGapMs);
      return;
    }
    const result = registerTap(previous.current, up);
    previous.current = result.previous;
    if (result.double) likeAt(up);
  };
  const onPointerCancel = () => {
    down.current = null;
    previous.current = null;
    cancelOpening();
  };

  return (
    <div
      className={`touch-manipulation ${className}`}
      data-slot="double-tap-like"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {children}
      {hearts.map((heart) => (
        <BigHeart key={heart.id} x={heart.x} y={heart.y} onDone={() => setHearts((shown) => shown.filter((other) => other.id !== heart.id))} />
      ))}
    </div>
  );
}

/** The large heart at a double tap's point: in, held, out; then gone. Under reduced motion it shows still, briefly. */
function BigHeart({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });
  useLayoutEffect(() => {
    // Held at its last frame (gone) until it is removed, so it never flashes back in between.
    const animation = play(ref.current, KEYFRAMES.bigHeart, { ...MOTION.bigHeart, fill: "both" });
    if (animation) {
      animation.onfinish = () => done.current();
      return () => animation.cancel();
    }
    const timer = setTimeout(() => done.current(), MOTION.bigHeart.duration);
    return () => clearTimeout(timer);
  }, []);
  return createPortal(
    <span
      ref={ref}
      aria-hidden
      data-slot="big-heart"
      className="pointer-events-none fixed z-50 text-like drop-shadow-lg"
      style={{ left: x, top: y, transform: "translate(-50%, -50%)" }}
    >
      <LikeIcon className="size-24 fill-current" strokeWidth={1.5} />
    </span>,
    document.body,
  );
}

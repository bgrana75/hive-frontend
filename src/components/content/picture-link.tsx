"use client";

import Link from "next/link";
import { useRef, type MouseEvent, type ReactNode } from "react";

import { pictureClickRoute } from "@/lib/double-tap";

export type PictureLinkProps = {
  /** The post's URL (the DTO's `url`): the same place its title links to. */
  href: string;
  /** Called as a mouse click opens the post (the title link's own `onClick`, e.g. `notePostOpening`). */
  onOpen?: () => void;
  children: ReactNode;
};

/**
 * A feed card's picture as a real link to its post, so a mouse opens it at once and a modified or
 * middle click opens a new tab like any link. A finger or a pen is the tap recogniser's instead
 * (`pictureClickRoute`): the click is cancelled and the surrounding `DoubleTapLike` (with
 * `onPictureTap`) opens the post after the double-tap window, or likes on a double tap. Out of the tab
 * order and hidden from screen readers: the title already links to the post (as the compact
 * thumbnail does).
 */
export function PictureLink({ href, onOpen, children }: PictureLinkProps) {
  const pointer = useRef<string | null>(null);
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const route = pictureClickRoute(pointer.current);
    pointer.current = null;
    if (route === "held") {
      event.preventDefault();
      return;
    }
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen?.();
  };
  return (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden
      draggable={false}
      data-picture-link
      data-slot="picture-link"
      className="block"
      onPointerDown={(event) => {
        pointer.current = event.pointerType;
      }}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}

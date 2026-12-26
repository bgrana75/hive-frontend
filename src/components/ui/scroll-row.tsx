"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/**
 * In a row that scrolls sideways, brings `item` into view when it is cut off: centred in the row.
 * The one rule for every scrolling pill or tab row (TabsList `overflow="scroll"`, NavTabs).
 */
export function keepInRow(row: HTMLElement, item: HTMLElement): void {
  const box = row.getBoundingClientRect();
  const own = item.getBoundingClientRect();
  if (own.left < box.left || own.right > box.right) row.scrollLeft += own.left - box.left - (box.width - own.width) / 2;
}

/**
 * A `<nav>` whose current link (`aria-current="page"`) is kept in view after every render, for link
 * rows that scroll sideways (a profile's tabs on a phone): arriving on the last tab shows it.
 */
export function ScrollRowNav(props: Omit<ComponentProps<"nav">, "ref">) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = ref.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && current) keepInRow(row, current);
  });
  return <nav ref={ref} {...props} />;
}

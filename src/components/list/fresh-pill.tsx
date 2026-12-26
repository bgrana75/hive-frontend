"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { NewerIcon } from "@/components/ui/icons";
import type { FreshCount } from "@/domain/feed/fresh";

export type FreshPillProps = {
  /** How much is newer, or null: nothing shows. */
  fresh: FreshCount | null;
  /** What the list holds: posts or snaps (the words). */
  kind: "posts" | "snaps";
  loading?: boolean;
  onPress: () => void;
};

/**
 * The "New posts" pill (docs/UI_DESIGN.md "Interactions"): floats under the tab row while the list is
 * read, sticks under the top bar when scrolled, takes no room in the list (nothing moves when it
 * appears). "3 new posts", "20+ new posts", or "New posts". Pressing it shows the fresh first page at
 * the top (`useFreshList`). Announced politely when it appears.
 */
export function FreshPill({ fresh, kind, loading = false, onPress }: FreshPillProps) {
  const t = useTranslations("Fresh");
  return (
    <div aria-live="polite" className="pointer-events-none sticky top-[calc(var(--hc-shell-top)+0.5rem)] z-20 flex h-0 justify-center" data-slot="fresh-pill">
      {fresh ? (
        <span className="pointer-events-auto press-sink">
          <Button variant="brand" size="sm" loading={loading} onClick={onPress} className="shadow-popup">
            <NewerIcon aria-hidden />
            {fresh.count > 0 ? t(`${kind}.count`, { count: fresh.count, more: fresh.more ? "yes" : "no" }) : t(`${kind}.some`)}
          </Button>
        </span>
      ) : null}
    </div>
  );
}

import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

/**
 * Snaps as X lays them out: one continuous surface, the snaps as rows divided by hairlines (no card
 * per snap). The timeline, a profile's Snaps tab, and a single snap among other results (Likes,
 * search) all put their SnapCards in one. Edge to edge on phones.
 */
export function SnapList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <Card as="div" padding="none" flushOnPhone aria-label={label} data-slot="snap-list">
      <div className="flex flex-col divide-y divide-border">{children}</div>
    </Card>
  );
}

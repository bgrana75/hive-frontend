import type { ReactNode } from "react";

/**
 * A page's own heading (the <h1>): the display face, 22px, 26px from `sm`; long words wrap. The one
 * look of every page title: plain pages (Saved, Communities, the legal pages) and the entity headers
 * (post, profile, community, topic, search). Placement comes from the parent.
 */
export function PageTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h1 id={id} className="font-display text-[22px] leading-tight font-semibold [overflow-wrap:anywhere] sm:text-[26px]">
      {children}
    </h1>
  );
}

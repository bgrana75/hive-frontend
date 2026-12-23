"use client";

import { useTranslations } from "next-intl";

import { RenderedBody } from "@/components/content/rendered-body";
import { Card } from "@/components/ui/card";
import { UserAvatar } from "@/components/user/user-avatar";
import type { SnapSummary } from "@/domain/snap/snap";

import { SnapActions } from "./snap-actions";
import { SnapMeta } from "./snap-meta";

export type SnapCardProps = {
  snap: SnapSummary;
  /** ISO "now" the page was computed at (SnapTimelinePage.asOf): the server's reference for time labels. */
  reference: string;
  /** The viewer's own new snap: posting, or posted and waiting for the timeline to include it. */
  pending?: { status: "posting" | "posted"; text: string } | null;
};

/**
 * A snap in the timeline (docs/mockups/snaps.light.dc.html, X layout): avatar beside the meta line
 * (author, age, "via" badge), the body from the one renderer, and the snap action row. Phones show
 * it edge to edge (mobile-snaps mock-up).
 */
export function SnapCard({ snap, reference, pending = null }: SnapCardProps) {
  const t = useTranslations("Snaps");
  return (
    <Card as="article" flushOnPhone aria-label={t("detail.title", { name: snap.author.name })} data-slot="snap-card">
      <div className="flex gap-3 max-sm:gap-2.5">
        <UserAvatar user={snap.author} size="lg" decorative />
        <div className="flex min-w-0 flex-1 flex-col gap-2 max-sm:gap-1.5">
          <SnapMeta snap={snap} reference={reference} status={pending ? t(pending.status) : null} />
          {snap.bodyHtml ? (
            <RenderedBody html={snap.bodyHtml} variant="snap" />
          ) : (
            <p className="text-base leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]">{pending?.text}</p>
          )}
          {pending?.status === "posting" ? null : <SnapActions snap={snap} />}
        </div>
      </div>
    </Card>
  );
}

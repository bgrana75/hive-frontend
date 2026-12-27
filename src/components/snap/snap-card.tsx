"use client";

import { useTranslations } from "next-intl";

import { RenderedBody } from "@/components/content/rendered-body";
import { DoubleTapLike } from "@/components/like/double-tap-like";
import { ClampedContent } from "@/components/ui/clamped-content";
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
 * A snap in the timeline (docs/mockups/snaps.light.dc.html, X layout): a row, not a card (it sits in a
 * `SnapList`, rows divided by hairlines): the avatar in a left column, then one line of author, age
 * and "via" app, the body from the one renderer (cut at ten lines with Show more) and the quiet
 * snap action row (under the text column; across the whole row on phones).
 */
export function SnapCard({ snap, reference, pending = null }: SnapCardProps) {
  const t = useTranslations("Snaps");
  return (
    <article
      aria-label={t("detail.title", { name: snap.author.name })}
      data-slot="snap-card"
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-3 pt-3 pb-1 sm:px-4"
    >
      <div className="row-span-2">
        <UserAvatar user={snap.author} size="md" decorative />
      </div>
      <SnapMeta snap={snap} reference={reference} status={pending ? t(pending.status) : null} />
      {snap.bodyHtml && !pending ? (
        // Text and pictures: a double tap likes; links, mentions and video facades keep their single tap.
        // A long snap is cut at ten lines with Show more (never on its own page, SnapDetail).
        <ClampedContent size="snap">
          <DoubleTapLike target={{ author: snap.author.name, permlink: snap.permlink }} count={snap.likeCount}>
            <RenderedBody html={snap.bodyHtml} variant="snap" />
          </DoubleTapLike>
        </ClampedContent>
      ) : snap.bodyHtml ? (
        <RenderedBody html={snap.bodyHtml} variant="snap" />
      ) : (
        // The one snap body style (`.hive-content` snap variant), for the text as it was typed.
        <p className="hive-content whitespace-pre-wrap" data-variant="snap">
          {pending?.text}
        </p>
      )}
      {/* The action row: under the text column, across the whole row on phones (room for the vote badge). */}
      <div className="col-span-2 sm:col-span-1 sm:col-start-2">{pending?.status === "posting" ? <div className="h-2" /> : <SnapActions snap={snap} />}</div>
    </article>
  );
}

"use client";

import { useTranslations } from "next-intl";

import { ActionBar } from "@/components/content/action-bar";
import { useContentActions } from "@/components/content/use-content-actions";
import { useShare } from "@/components/content/use-share";
import type { SnapSummary } from "@/domain/snap/snap";

export type SnapActionsProps = {
  snap: Pick<SnapSummary, "author" | "permlink" | "url" | "likeCount" | "replyCount" | "payout">;
  /** Where the reply count points: the snap (timeline) or its reply section (the snap page). */
  repliesHref?: string;
  /** The quiet X-like row (default); Shorts pass false so a snap's short matches a post's. */
  quiet?: boolean;
};

/**
 * A snap's action row (ActionBar, snap variant: like, replies, tip, share, vote) wired the one way
 * (`useContentActions`), like PostActions: the heart likes, the vote badge opens the weight control.
 */
export function SnapActions({ snap, repliesHref = snap.url, quiet = true }: SnapActionsProps) {
  const actions = useContentActions({ author: snap.author.name, permlink: snap.permlink }, snap.likeCount, snap.payout);
  const share = useShare();
  const t = useTranslations("Snaps");
  return (
    <ActionBar
      variant="snap"
      quiet={quiet}
      like={actions.like}
      replies={{ count: snap.replyCount, href: repliesHref }}
      vote={actions.vote}
      onTip={actions.onTip}
      onShare={() => share({ path: snap.url, title: t("detail.title", { name: snap.author.name }) })}
    />
  );
}

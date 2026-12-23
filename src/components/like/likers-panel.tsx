"use client";

import { useTranslations } from "next-intl";

import { ReactionList, ReactionRow } from "@/components/content/reaction-list";
import type { Liker } from "@/domain/like/like";

export type LikersPanelProps = {
  /** Newest first; the viewer's own like first when they just liked. */
  likers: readonly Liker[];
  /** The viewer's account, to mark their row; null when logged out. */
  viewer: string | null;
  status: "loading" | "ready" | "error";
  hasMore: boolean;
  loadingMore?: boolean;
  onMore: () => void;
  onRetry: () => void;
  /** "Now" for the relative times. */
  reference: string;
};

/**
 * Who liked an item (built, not yet approved), newest first: each row the account and when. Over
 * the shared `ReactionList` / `ReactionRow`, like the voters list, without anything financial.
 * `useLikeControl` loads it; `LikeControl` shows it from the heart's count.
 */
export function LikersPanel({ likers, viewer, status, hasMore, loadingMore = false, onMore, onRetry, reference }: LikersPanelProps) {
  const t = useTranslations("Like.likers");
  return (
    <ReactionList
      status={status}
      empty={likers.length === 0}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onRetry={onRetry}
      listLabel={t("list")}
      emptyText={t("empty")}
      errorText={t("error")}
      footer={<p className="text-xs text-muted-foreground">{t("hint")}</p>}
    >
      {likers.map(({ liker, likedAt }) => (
        <ReactionRow key={liker.name} user={liker} mine={liker.name === viewer} date={likedAt} reference={reference} />
      ))}
    </ReactionList>
  );
}

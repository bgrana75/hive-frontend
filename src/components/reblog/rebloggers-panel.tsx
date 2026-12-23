"use client";

import { useTranslations } from "next-intl";

import { ReactionList, ReactionRow } from "@/components/content/reaction-list";
import type { Reblogger } from "@/domain/reblog/reblog";

export type RebloggersPanelProps = {
  /** Newest first. */
  rebloggers: readonly Reblogger[];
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
 * Who reblogged a post (built, not yet approved), newest first: each row the account and when. Over
 * the shared `ReactionList` / `ReactionRow`, like the likers list. `useReblogControl` loads it;
 * `ReblogControl` shows it from the count.
 */
export function RebloggersPanel({ rebloggers, viewer, status, hasMore, loadingMore = false, onMore, onRetry, reference }: RebloggersPanelProps) {
  const t = useTranslations("Reblog.rebloggers");
  return (
    <ReactionList
      status={status}
      empty={rebloggers.length === 0}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onRetry={onRetry}
      listLabel={t("list")}
      emptyText={t("empty")}
      errorText={t("error")}
      footer={<p className="text-xs text-muted-foreground">{t("hint")}</p>}
    >
      {rebloggers.map(({ reblogger, rebloggedAt }) => (
        <ReactionRow key={reblogger.name} user={reblogger} mine={reblogger.name === viewer} date={rebloggedAt} reference={reference} />
      ))}
    </ReactionList>
  );
}

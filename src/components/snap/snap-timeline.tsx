"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { contentKey } from "@/domain/content/content";
import type { SnapTimelinePage } from "@/domain/snap/snap";
import { loadMoreAuthorSnaps, loadMoreSnaps } from "@/domain/snap/snap.actions";

import { SnapCard } from "./snap-card";
import { useSnapCompose } from "./snap-compose-provider";

/**
 * The snaps timeline: the viewer's own new snaps first (until the timeline contains them), then
 * the snaps, then "Load more" until the end. Later pages come from a Server Action reading the
 * same cached DAL; a snap already shown is not repeated. With `author`, one account's snaps (their
 * profile's Snaps tab): the same cards, later pages from that author's list, no pending snaps.
 */
export function SnapTimeline({ initialPage, author }: { initialPage: SnapTimelinePage; author?: string }) {
  const t = useTranslations("Snaps");
  const composeContext = useSnapCompose();
  const compose = author ? null : composeContext;
  const [pages, setPages] = useState<SnapTimelinePage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;

  const seen = new Set<string>();
  const items = pages.flatMap((page) =>
    page.snaps.flatMap((snap) => {
      const key = contentKey(snap.author.name, snap.permlink);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ snap, reference: page.asOf }];
    }),
  );
  const pending = (compose?.pending ?? []).filter(({ snap }) => !seen.has(contentKey(snap.author.name, snap.permlink)));

  if (items.length === 0 && pending.length === 0) {
    return author ? (
      <EmptyState title={t("empty.author.title")} description={t("empty.author.description", { name: author })} />
    ) : (
      <EmptyState title={t("empty.title")} description={t("empty.description")} />
    );
  }

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = author ? await loadMoreAuthorSnaps(author, nextCursor) : await loadMoreSnaps(nextCursor);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(t("loadMoreError"));
    });
  };

  return (
    <div className="flex flex-col gap-3.5 max-sm:gap-0 max-sm:[&>*+*]:-mt-px">
      {pending.map(({ snap, text, status }) => (
        <SnapCard key={snap.id} snap={snap} reference={snap.createdAt} pending={{ status, text }} />
      ))}
      {items.map(({ snap, reference }) => (
        <SnapCard key={snap.id} snap={snap} reference={reference} />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
    </div>
  );
}

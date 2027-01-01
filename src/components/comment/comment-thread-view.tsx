"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";

import type { LoadOutcome } from "@/components/list/use-auto-load";
import { loadOutcomeOf } from "@/components/list/use-paged-list";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import type { CommentNode, CommentPage, CommentSort } from "@/domain/comment/comment";
import { loadMoreComments } from "@/domain/comment/comment.actions";

import { CommentList } from "./comment-thread";
import { useThreadWriting } from "./comment-thread-context";

export type CommentThreadViewProps = {
  /** What the thread hangs from: the post, or the comment whose permalink is open. */
  anchor: { author: string; permlink: string };
  sort: CommentSort;
  /** The first page, rendered on the server. */
  initialPage: CommentPage;
  /** When a comment's permalink is open: its key (highlighted) and the full discussion's URL. */
  focus?: { key: string; postUrl: string } | null;
  /** Reads the page at `offset`: the Server Action by default; the thread the reader's browser read pages it itself. */
  loadPage?: (offset: number) => Promise<{ success: boolean; data?: CommentPage }>;
};

/**
 * The comments under a post (or one comment's thread on its permalink): the threads, then "Load
 * more" for further top-level comments, which pages the same cached tree through a Server Action.
 * Remount it (`key={sort}`) to start over in another order.
 */
export function CommentThreadView({ anchor, sort, initialPage, focus = null, loadPage }: CommentThreadViewProps) {
  const t = useTranslations("Comments");
  const [pages, setPages] = useState<CommentPage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextOffset = pages[pages.length - 1].nextOffset;
  const writing = useThreadWriting();
  const prune = writing?.prune;
  // What the top-level threads reply to (on a comment's own page: its parent, not the comment).
  const threadsParentKey = initialPage.parentKey;

  // The viewer's new replies leave the pending list once the loaded tree contains them.
  useEffect(() => {
    if (!prune) return;
    const keys = new Set<string>();
    const walk = (nodes: CommentNode[]) => nodes.forEach((node) => (keys.add(node.key), walk(node.children)));
    pages.forEach((page) => walk(page.threads));
    prune(keys);
  }, [pages, prune]);

  const loadMore = (): Promise<LoadOutcome> => {
    if (nextOffset === null) return Promise.resolve("loaded");
    return new Promise((resolve) => {
      startLoading(async () => {
        const result = loadPage ? await loadPage(nextOffset) : await loadMoreComments(anchor.author, anchor.permlink, sort, nextOffset);
        const page = result.data;
        if (result.success && page) setPages((current) => [...current, page]);
        else toast.error(t("loadMoreError"));
        resolve(loadOutcomeOf(result));
      });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {focus ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border px-3 py-2 text-[13px] text-muted-foreground">
          <span>{t("singleThread")}</span>
          <Link href={focus.postUrl} className="focus-ring rounded-sm font-semibold text-foreground hover:underline">
            {t("viewFullDiscussion")}
          </Link>
          {initialPage.parentUrl ? (
            <Link href={initialPage.parentUrl} className="focus-ring rounded-sm font-semibold text-foreground hover:underline">
              {t("parentComment")}
            </Link>
          ) : null}
        </div>
      ) : null}
      {initialPage.threads.length === 0 && !writing?.changes.added.some((entry) => entry.node.parentKey === threadsParentKey) ? (
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      ) : (
        <>
          {pages.map((page, index) => (
            <CommentList
              key={index}
              comments={page.threads}
              reference={page.asOf}
              focusKey={focus?.key ?? null}
              parentKey={index === pages.length - 1 ? threadsParentKey : null}
            />
          ))}
          {nextOffset !== null ? <LoadMore onLoadMore={loadMore} loading={loading} /> : null}
          {initialPage.loaded < initialPage.total && nextOffset === null ? (
            <p className="text-[13px] text-muted-foreground">
              {t("truncated", { loaded: initialPage.loaded, total: initialPage.total })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

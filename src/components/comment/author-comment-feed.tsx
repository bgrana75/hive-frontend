"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import type { AuthorCommentPage } from "@/domain/comment/comment";
import { loadMoreAuthorComments } from "@/domain/comment/comment.actions";

import { AuthorCommentCard } from "./author-comment-card";

/**
 * An author's comments, newest first, then "Load more" (a Server Action reading the same cached
 * DAL). A page can hold fewer comments than usual (an author's snaps are skipped), never repeats.
 */
export function AuthorCommentFeed({ author, initialPage }: { author: string; initialPage: AuthorCommentPage }) {
  const t = useTranslations("Profile");
  const [pages, setPages] = useState<AuthorCommentPage[]>([initialPage]);
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;
  const seen = new Set<string>();
  const items = pages.flatMap((page) =>
    page.comments.flatMap((comment) => {
      if (seen.has(comment.key)) return [];
      seen.add(comment.key);
      return [{ comment, reference: page.asOf }];
    }),
  );

  const loadMore = () => {
    if (nextCursor === null) return;
    startLoading(async () => {
      const result = await loadMoreAuthorComments(author, nextCursor);
      const page = result.data;
      if (result.success && page) setPages((current) => [...current, page]);
      else toast.error(t("loadMoreError"));
    });
  };

  if (items.length === 0 && nextCursor === null) {
    return <EmptyState title={t("comments.empty.title")} description={t("comments.empty.description", { name: author })} />;
  }

  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {items.map(({ comment, reference }) => (
        <AuthorCommentCard key={comment.key} comment={comment} reference={reference} />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
    </div>
  );
}

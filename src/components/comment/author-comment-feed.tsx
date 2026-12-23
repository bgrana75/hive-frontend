"use client";

import { useTranslations } from "next-intl";
import { usePagedList } from "@/components/list/use-paged-list";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import type { AuthorCommentPage } from "@/domain/comment/comment";
import { loadMoreAuthorComments } from "@/domain/comment/comment.actions";

import { AuthorCommentCard } from "./author-comment-card";

/**
 * An author's comments, newest first, then "Load more" (a Server Action reading the same cached
 * DAL). A page can hold fewer comments than usual (an author's snaps are skipped), never repeats.
 */
export function AuthorCommentFeed({ author, initialPage }: { author: string; initialPage: AuthorCommentPage }) {
  const t = useTranslations("Profile");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `comments:${author}`,
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: (cursor) => loadMoreAuthorComments(author, cursor),
    errorMessage: t("loadMoreError"),
  });
  const seen = new Set<string>();
  const items = pages.flatMap((page) =>
    page.comments.flatMap((comment) => {
      if (seen.has(comment.key)) return [];
      seen.add(comment.key);
      return [{ comment, reference: page.asOf }];
    }),
  );

  if (items.length === 0 && done) {
    return <EmptyState title={t("comments.empty.title")} description={t("comments.empty.description", { name: author })} />;
  }

  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      {items.map(({ comment, reference }) => (
        <AuthorCommentCard key={comment.key} comment={comment} reference={reference} />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
    </div>
  );
}

import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";

import { COMMENTS_ID } from "@/components/post/post-detail";
import { Card } from "@/components/ui/card";
import { ErrorBoundary } from "@/components/ui/error-state";
import type { CommentSort } from "@/domain/comment/comment";

import { RootCommentComposer } from "./comment-composer";
import { CommentHeading } from "./comment-heading";
import { CommentSortTabs } from "./comment-sort-tabs";
import { CommentThreadProvider } from "./comment-thread-context";
import { CommentThreadSkeleton } from "./comment-thread-skeleton";

/**
 * The ONE comment section under a post or a snap (`root`): composer, heading, sort, and the thread
 * (`children`: read on the server, or by the reader's browser) behind its own boundary. Renders on
 * the server and in the browser views alike.
 */
export function CommentSection({ root, total, sort, children }: { root: { author: string; permlink: string }; total: number; sort: CommentSort; children: ReactNode }) {
  const t = useTranslations("Comments");
  return (
    <Card as="section" padding="lg" flushOnPhone id={COMMENTS_ID} aria-labelledby="comments-heading" className="scroll-mt-20">
      <CommentThreadProvider root={root}>
        <RootCommentComposer post={root} />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <CommentHeading total={total} />
          <CommentSortTabs sort={sort} />
        </div>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense key={sort} fallback={<CommentThreadSkeleton />}>
            {children}
          </Suspense>
        </ErrorBoundary>
      </CommentThreadProvider>
    </Card>
  );
}

import type { ReactNode } from "react";
import { Suspense } from "react";

import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { PageLayout, PageTitle } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";

/**
 * The frame of a private page of posts (Saved, Recently seen): title and one line under it, then
 * the list (`children`, read with the session) behind its skeleton and error state. Static frame;
 * the list streams in.
 */
export function PersonalPostsPage({
  title,
  description,
  error,
  children,
}: {
  title: string;
  description: string;
  error: { title: string; description: string };
  children: ReactNode;
}) {
  return (
    <PageLayout>
      <div className="flex flex-col gap-1 px-3 pt-3 sm:px-0 sm:pt-0">
        <PageTitle>{title}</PageTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <ErrorBoundary title={error.title} description={error.description}>
        <Suspense fallback={<PostFeedSkeleton />}>{children}</Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

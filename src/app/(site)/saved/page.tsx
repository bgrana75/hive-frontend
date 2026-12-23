import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { SavedPosts } from "@/components/bookmark/saved-posts";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { getSavedPage } from "@/domain/bookmark/bookmark.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Saved");
  return { title: t("title"), robots: { index: false } };
}

/** The logged-in user's saved posts (private). Static frame; the list streams in with the session. */
export default async function SavedPage() {
  const t = await getTranslations("Saved");
  return (
    <PageLayout>
      <div className="flex flex-col gap-1 px-3 pt-3 sm:px-0 sm:pt-0">
        <h1 className="text-[22px] leading-tight font-bold sm:text-[26px]">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<PostFeedSkeleton />}>
          <SavedList />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

async function SavedList() {
  const result = await getSavedPage(null);
  if (result.status !== "ok") redirect(routes.login(routes.saved()));
  return <SavedPosts initialPage={result.page} />;
}

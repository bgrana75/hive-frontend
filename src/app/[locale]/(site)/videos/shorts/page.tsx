import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { ShortsView } from "@/components/video/shorts-view";
import { ShortsFeedSkeleton } from "@/components/video/shorts-feed-skeleton";
import { ShortsViewHead } from "@/components/video/video-view-tabs";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { routes } from "@/config/routes";

/**
 * The Videos section's Shorts view (`/videos/shorts`): 3Speak's shorts, one per screen, ranked by
 * us (src/domain/feed/shorts.ts). The view tabs stay at the top; the feed streams in (3Speak's list
 * and our mirror, cached; per reader when logged in).
 */
export default async function ShortsPage() {
  const t = await getTranslations("Videos.shorts");
  return (
    <PageLayout wide section="videos">
      <h1 className="sr-only">{t("heading")}</h1>
      <ShortsViewHead />
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<ShortsFeedSkeleton />}>
          <ShortsView />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Videos.shorts");
  return { title: t("heading"), description: t("description"), alternates: await seoAlternates(routes.shorts(), "localised") };
}

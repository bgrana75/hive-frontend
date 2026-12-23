import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PopularCommunities } from "@/components/community/popular-communities";
import { PopularCommunitiesSkeleton } from "@/components/community/popular-communities-skeleton";
import { LikesExplainer } from "@/components/like/likes-explainer";
import { ErrorBoundary } from "@/components/ui/error-state";
import { getPopularCommunities } from "@/domain/community/community.data";

/** The right sidebar of the general feeds (home, topics): popular communities and what likes are. */
export async function FeedSidebar() {
  const t = await getTranslations("Sidebar");
  return (
    <>
      <ErrorBoundary title={t("communitiesError")}>
        <Suspense fallback={<PopularCommunitiesSkeleton />}>
          <PopularCommunitiesBox />
        </Suspense>
      </ErrorBoundary>
      <LikesExplainer />
    </>
  );
}

async function PopularCommunitiesBox() {
  return <PopularCommunities communities={await getPopularCommunities()} />;
}

import { getTranslations } from "next-intl/server";

import { ScopedPostFeed } from "@/components/post/scoped-post-feed";
import { FeedSidebar } from "@/components/shell/feed-sidebar";
import { PageLayout } from "@/components/shell/page-layout";
import { ALL_POSTS } from "@/domain/post/post";

/**
 * The Posts home feed. The shell, heading and sidebar frame are static and paint at once; the
 * sort (a search param) and the feed stream in behind Suspense, so the page never waits for the
 * database to show something.
 */
export default async function HomePage({ searchParams }: PageProps<"/[locale]">) {
  const t = await getTranslations("Feed");
  return (
    <PageLayout aside={<FeedSidebar />}>
      <h1 className="sr-only">{t("heading")}</h1>
      <ScopedPostFeed scope={ALL_POSTS} searchParams={searchParams} />
    </PageLayout>
  );
}

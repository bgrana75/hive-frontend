import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ScopedPostFeed } from "@/components/post/scoped-post-feed";
import { JsonLd } from "@/components/seo/json-ld";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { FeedSidebar } from "@/components/shell/feed-sidebar";
import { PageLayout } from "@/components/shell/page-layout";
import { routes } from "@/config/routes";
import { ALL_POSTS } from "@/domain/post/post";
import { websiteJsonLd } from "@/domain/seo/json-ld";

/**
 * The Posts home feed. The shell, heading and sidebar frame are static and paint at once; the
 * sort (a search param) and the feed stream in behind Suspense, so the page never waits for the
 * database to show something.
 */
/** The site's title and description (the root layout's); the canonical and language alternates of a landing page. */
export async function generateMetadata(): Promise<Metadata> {
  return { alternates: await seoAlternates(routes.home(), "localised") };
}

export default async function HomePage({ searchParams }: PageProps<"/[locale]">) {
  const t = await getTranslations("Feed");
  return (
    <PageLayout aside={<FeedSidebar />}>
      <JsonLd data={websiteJsonLd()} />
      <h1 className="sr-only">{t("heading")}</h1>
      <ScopedPostFeed scope={ALL_POSTS} searchParams={searchParams} />
    </PageLayout>
  );
}

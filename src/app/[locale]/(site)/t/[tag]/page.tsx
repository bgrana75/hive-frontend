import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PageHeaderSkeleton } from "@/components/community/community-skeletons";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { ScopedPostFeed } from "@/components/post/scoped-post-feed";
import { FeedSidebar } from "@/components/shell/feed-sidebar";
import { PageLayout } from "@/components/shell/page-layout";
import { TopicHeader } from "@/components/topic/topic-header";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { decodeSegment, routes } from "@/config/routes";
import { communityOf, topicOf } from "@/domain/content/content";

type Props = PageProps<"/[locale]/t/[tag]">;

/**
 * A topic (`/t/<tag>`): every public post carrying the tag, in a community or not, with the same
 * feed, sorts, caps and cards as home. A tag in another form (case, `#`) moves to its stored form;
 * a community name moves to the community; anything that is not a tag is a 404.
 */
export default async function TopicPage({ params, searchParams }: Props) {
  return (
    <PageLayout aside={<FeedSidebar />}>
      <Suspense
        fallback={
          <>
            <PageHeaderSkeleton />
            <PostFeedSkeleton />
          </>
        }
      >
        <TopicView params={params} searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

async function tagFor(params: Props["params"]): Promise<string> {
  const raw = decodeSegment((await params).tag);
  const community = communityOf(raw.trim().toLowerCase());
  if (community) permanentRedirect(routes.community(community));
  const tag = topicOf(raw);
  if (!tag) notFound();
  if (tag !== raw) permanentRedirect(routes.topic(tag));
  return tag;
}

async function TopicView({ params, searchParams }: Props) {
  const tag = await tagFor(params);
  return (
    <>
      <TopicHeader tag={tag} />
      <ScopedPostFeed scope={{ kind: "topic", tag }} searchParams={searchParams} />
    </>
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tag = topicOf(decodeSegment((await params).tag));
  if (!tag) {
    const t = await getTranslations("NotBuilt");
    return { title: t("topicNotFound.title") };
  }
  const t = await getTranslations("Topic");
  const title = t("title", { tag });
  const description = t("description", { tag });
  return { title, description, alternates: await seoAlternates(routes.topic(tag), "content"), openGraph: { type: "website", url: routes.topic(tag), title, description } };
}
